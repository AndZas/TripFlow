import asyncio
import json
import logging
import os
import time
from functools import partial
from uuid import uuid4

import httpx

from . import mock_results
from .attraction_cache import AttractionCache, attraction_fingerprint
from .attraction_web import discover_web, place_key
from .attractions import discover, rank_places
from .budget import BudgetError, estimate, failed_budget
from .budget_cache import BudgetCache, budget_fingerprint
from .database import Database
from .hotel_catalog import HotelCatalog
from .hotel_enrichment import HotelEnrichment
from .hotel_evidence import Exchange
from .hotel_tools import BudgetStop, HotelTools, JOB_SECONDS, SLOTS, SearchInterrupted, fetch_fx, initialize_attempts, search_profile
from .hotels import HotelSearch, result_for
from .preference_model import AnalysisError
from .preferences import PreferenceAnalysis
from .schemas import BudgetRequest, Destination, LocatedTrip, RecommendationsRequest, TaskRequest


logger = logging.getLogger("uvicorn.error")
DEMO_CLIENT_ID = "demo"
HOUR_SECONDS = 3600
USAGE_DAYS = 7
LEASE_SECONDS = 18
BUDGET_HANDLER_VERSION = 4

TASKS_SCHEMA = """
    CREATE TABLE IF NOT EXISTS tasks (
        client_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload TEXT NOT NULL,
        result TEXT,
        finished INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (client_id, task_id)
    )
"""


class TaskConflict(Exception):
    pass


class TaskStore:
    def __init__(self, connection: Database, provider: httpx.AsyncClient, configured: bool,
                 external: httpx.AsyncClient, destinations: dict[str, Destination]):
        self.connection = connection
        self.provider = provider
        self.configured = configured
        self.external = external
        self.destinations = destinations
        self.hotel_profile = search_profile()
        self.hotel_enrichment = os.getenv("HOTEL_ENRICHMENT", "on").strip().lower() != "off"
        self.geoapify_key = os.getenv("GEOAPIFY_API_KEY", "").strip()
        self.budget_slots = asyncio.Semaphore(SLOTS)
        with connection.transaction():
            columns = connection.columns("tasks")
            if columns and "client_id" not in columns:
                connection.execute("ALTER TABLE tasks RENAME TO tasks_before_portal")
                connection.execute(TASKS_SCHEMA)
                connection.execute("""
                    INSERT INTO tasks (client_id, task_id, operation, payload, result, finished, created_at)
                    SELECT ?, task_id, operation, payload, result, finished, 0
                    FROM tasks_before_portal
                """, (DEMO_CLIENT_ID,))
                connection.execute("DROP TABLE tasks_before_portal")
            else:
                connection.execute(TASKS_SCHEMA)
            columns = connection.columns("tasks")
            for name, declaration in (
                ("handler_version", "INTEGER NOT NULL DEFAULT 1"), ("hotel_started", "BIGINT"),
                ("hotel_lease", "TEXT"), ("hotel_expires_at", "BIGINT"), ("hotel_job", "INTEGER NOT NULL DEFAULT 0"),
                ("budget_diagnostics", "TEXT"),
            ):
                if name not in columns:
                    connection.execute(f"ALTER TABLE tasks ADD COLUMN {name} {declaration}")
            connection.execute("CREATE INDEX IF NOT EXISTS tasks_by_client_date ON tasks(client_id, created_at DESC)")
            connection.execute("""
                CREATE INDEX IF NOT EXISTS hotel_jobs_pending ON tasks(created_at)
                WHERE hotel_job = 1 AND result IS NULL
            """)
            connection.execute("""
                CREATE TABLE IF NOT EXISTS hotel_worker_slots (
                    slot INTEGER PRIMARY KEY, lease TEXT, expires_at BIGINT NOT NULL DEFAULT 0
                )
            """)
            for slot in range(SLOTS):
                connection.execute("INSERT INTO hotel_worker_slots (slot) VALUES (?) ON CONFLICT DO NOTHING", (slot,))
            initialize_attempts(connection)
            self.hotels = HotelCatalog(connection)
            self.attraction_cache = AttractionCache(connection)
            self.budget_cache = BudgetCache(connection)

            connection.execute("""
                CREATE TABLE IF NOT EXISTS api_usage_hours (
                    client_id TEXT NOT NULL, hour INTEGER NOT NULL,
                    submissions INTEGER NOT NULL, polls INTEGER NOT NULL, errors INTEGER NOT NULL,
                    PRIMARY KEY (client_id, hour)
                )
            """)
        self.preferences = PreferenceAnalysis(connection, provider, configured)

    def record_usage(self, client_id: str, method: str, status_code: int) -> None:
        hour = int(time.time()) // HOUR_SECONDS
        self.connection.execute(
            """INSERT INTO api_usage_hours (client_id, hour, submissions, polls, errors) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(client_id, hour) DO UPDATE SET
                 submissions = api_usage_hours.submissions + excluded.submissions,
                 polls = api_usage_hours.polls + excluded.polls,
                 errors = api_usage_hours.errors + excluded.errors""",
            (client_id, hour, int(method == "POST"), int(method == "GET"), int(status_code >= 400)),
        )

    def usage(self, client_id: str) -> dict:
        hour = int(time.time()) // HOUR_SECONDS
        rows = self.connection.execute(
            """SELECT hour, submissions, polls, errors FROM api_usage_hours
               WHERE client_id = ? AND hour BETWEEN ? AND ? ORDER BY hour""",
            (client_id, hour - USAGE_DAYS * 24 + 1, hour),
        ).fetchall()
        return {
            "last24h": sum(posts + polls for bucket, posts, polls, _ in rows if bucket >= hour - 23),
            "submissions": sum(posts for _, posts, _, _ in rows),
            "polls": sum(polls for _, _, polls, _ in rows),
            "errors": sum(errors for _, _, _, errors in rows),
            "peakPerHour": max((posts + polls for _, posts, polls, _ in rows), default=0),
            "lastRequestHour": rows[-1][0] * HOUR_SECONDS if rows else None,
        }

    def prune_expired(self) -> None:
        hour = int(time.time()) // HOUR_SECONDS
        self.connection.execute("DELETE FROM api_usage_hours WHERE hour < ?", (hour - USAGE_DAYS * 24,))
        self.attraction_cache.prune()
        self.budget_cache.prune()

    def accept(self, client_id: str, operation: str, request: TaskRequest) -> bool:
        body = request.model_dump(mode="json")
        if body.get("targetHotelTotalRub") is None:
            body.pop("targetHotelTotalRub", None)
        payload = json.dumps(body, sort_keys=True, ensure_ascii=False)
        with self.connection.transaction():
            inserted = self.connection.execute(
                "INSERT INTO tasks (client_id, task_id, operation, payload, created_at, handler_version, hotel_job) "
                "VALUES (?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT(client_id, task_id) DO NOTHING",
                (client_id, request.taskId, operation, payload, int(time.time()),
                 BUDGET_HANDLER_VERSION if operation == "budget" else 3,
                 int(isinstance(request, RecommendationsRequest) and request.targets == "hotels")),
            )
            if inserted.rowcount:
                if operation == "recommendations":
                    self.preferences.register(client_id, request.taskId)
                return True
            previous = self.connection.execute(
                "SELECT operation, payload FROM tasks WHERE client_id = ? AND task_id = ?",
                (client_id, request.taskId),
            ).fetchone()
            previous_body = json.loads(previous[1])
            if previous_body.get("targetHotelTotalRub") is None:
                previous_body.pop("targetHotelTotalRub", None)
            previous_body.pop("callbackUrl", None)  # Older stored requests.
            if previous[0] != operation or previous_body != json.loads(payload):
                raise TaskConflict
        return False

    def pending(self) -> list[tuple[str, str]]:
        return self.connection.execute("SELECT client_id, task_id FROM tasks WHERE result IS NULL").fetchall()

    def load(self, client_id: str, task_id: str) -> tuple[str, str, str | None]:
        return self.connection.execute(
            "SELECT operation, payload, result FROM tasks WHERE client_id = ? AND task_id = ?", (client_id, task_id)
        ).fetchone()

    def status(self, client_id: str, task_id: str) -> dict | None:
        row = self.connection.execute(
            "SELECT result FROM tasks WHERE client_id = ? AND task_id = ?", (client_id, task_id)
        ).fetchone()
        if row is None:
            return None
        if row[0] is None:
            return {"taskId": task_id, "status": "pending", "result": None}
        result = json.loads(row[0])
        for hotel in result.get("results", {}).get("hotels", {}).get("items", []):
            hotel.pop("tariff", None)  # Results saved before the contract change.
        return {"taskId": task_id, "status": "completed", "result": result}

    async def run(self, client_id: str, task_id: str) -> None:
        identity = (client_id, task_id)
        row = self.connection.execute(
            "SELECT operation, payload, result, handler_version FROM tasks WHERE client_id = ? AND task_id = ?", identity
        ).fetchone()
        if row is None:
            return
        operation, payload, result, version = row
        if result is None:
            body = json.loads(payload)
            body.pop("callbackUrl", None)
            if version >= 2 and operation == "recommendations" and body["targets"] == "hotels":
                await self.run_hotels(identity, body)
                return
            if version >= 3 and operation == "recommendations" and body["targets"] == "attractions":
                await self.run_attractions(identity, body)
                return
            if version >= BUDGET_HANDLER_VERSION and operation == "budget":
                await self.run_budget(identity, body)
                return
            if operation == "recommendations":
                await self.analyze_preferences(identity, body)
            self.save_result(identity, build_result(task_id, operation, body, historical=version < 2))

    def save_result(self, identity, result) -> bool:
        saved = self.connection.execute(
            "UPDATE tasks SET result = ?, finished = 1 WHERE client_id = ? AND task_id = ? AND result IS NULL",
            (json.dumps(result, ensure_ascii=False), *identity),
        )
        return bool(saved.rowcount)

    async def analyze_preferences(self, identity, body, *, timeout=None):
        started = time.monotonic()
        try:
            async with asyncio.timeout(timeout):
                await self.preferences.run(*identity, body)
        except TimeoutError:
            error = "timeout"
        except Exception:
            logger.exception("Preference analysis failed internally")
            error = "internal"
        else:
            return
        try:
            self.preferences.finish_task(*identity, "failed", round((time.monotonic() - started) * 1000), error)
        except Exception:
            logger.exception("Could not save the preference analysis status")

    def destination_for(self, request: TaskRequest) -> Destination | None:
        return (request.trip.destination if isinstance(request.trip, LocatedTrip)
                else self.destinations.get(request.trip.destinationId))

    def confirmed_breakfast(self, client_id, request, destination):
        selected = request.selectedHotel
        trip = request.trip
        if selected is None or selected.price is None or trip.startDate == trip.endDate:
            return None

        # A property amenity or a different offer at the same hotel cannot establish inclusion.
        rows = self.connection.execute("""
            SELECT tasks.payload, hotel_diagnostics.outcome FROM tasks JOIN hotel_diagnostics
            USING (client_id, task_id) WHERE tasks.client_id = ? AND tasks.hotel_job = 1
            AND hotel_diagnostics.outcome IS NOT NULL AND tasks.result IS NOT NULL
            ORDER BY tasks.created_at DESC
        """, (client_id,))
        expected = trip.model_dump(mode="json", include={"startDate", "endDate", "travelers"})
        proof = None
        for payload, outcome in rows:
            saved_trip = json.loads(payload)["trip"]
            if any(saved_trip.get(key) != value for key, value in expected.items()):
                continue
            if saved_trip.get("destination", None) != destination.model_dump() and (
                "destinationId" not in saved_trip or self.destinations.get(saved_trip["destinationId"]) != destination
            ):
                continue
            for match in json.loads(outcome).get("hotels", []):
                item, price = match["item"], match["price"]
                if (item["objectId"], item["price"]) != (selected.objectId, selected.price):
                    continue
                rate = price.get("rate") or {}
                policies = rate.get("policies", [])
                if (price.get("level") != "offer" or price.get("basis") != "dated"
                        or "breakfast_included" not in policies or "breakfast_extra" in policies
                        or not rate.get("sourceUrl") or not rate.get("unitQuote")):
                    return None
                evidence = {"sourceUrl": rate["sourceUrl"], "quote": rate["unitQuote"]}
                if proof is not None and proof != evidence:
                    return None
                proof = evidence
        return proof

    async def run_budget(self, identity, body):
        client_id, task_id = identity
        started = time.monotonic()
        diagnostics = {}
        try:
            request = BudgetRequest.model_validate(body)
            destination = self.destination_for(request)
            if destination is None:
                raise BudgetError("destination")
            region = (self.hotels.geography(self.hotels.hint_key(destination)) or {}).get("region")
            breakfast = self.confirmed_breakfast(client_id, request, destination)
            key = budget_fingerprint(request, destination, region, breakfast)
            async with self.budget_cache.lock(client_id, key):
                if self.load(*identity)[2] is not None:
                    return
                cached = self.budget_cache.result(client_id, key)
                if cached:
                    source_task_id, result = cached
                    result["taskId"] = task_id
                    self.save_budget(identity, result, {"reusedFromTaskId": source_task_id}, started)
                    logger.info("Budget cache hit task_id=%r source_task_id=%r", task_id, source_task_id)
                    return
                if not self.configured:
                    raise BudgetError("not_configured")
                async with self.budget_slots, asyncio.timeout(70):
                    expenses, diagnostics = await estimate(
                        request, destination, region, self.provider, Exchange(partial(fetch_fx, self.external)),
                        breakfast, self.budget_cache,
                    )
                result = {"taskId": task_id, "event": "budget.finished", "status": "succeeded", "expenses": expenses}
                self.save_budget(identity, result, diagnostics, started, cache_key=key)
                logger.info("Budget computed task_id=%r web_rate_cache_hit=%s", task_id, diagnostics["webRateCacheHit"])
        except Exception as error:
            if isinstance(error, BudgetError):
                reason = str(error)
            elif isinstance(error, (AnalysisError, SearchInterrupted)):
                reason = error.code
            elif isinstance(error, TimeoutError):
                reason = "timeout"
            else:
                logger.exception("Budget task %r failed internally", task_id)
                reason = "internal"
            messages = {
                "not_configured": "Для расчёта сметы требуется настроенный DeepSeek.",
                "missing_rates": "Не удалось получить местные ставки питания и транспорта.",
                "invalid_rates": "Не удалось проверить найденные местные ставки.",
                "invalid_plan": "DeepSeek не вернул пригодный план расходов.",
            }
            diagnostics["error"] = reason
            result = failed_budget(task_id, "BUDGET_ESTIMATE_FAILED",
                                   messages.get(reason, "Не удалось завершить расчёт сметы. Попробуйте ещё раз."))
            self.save_budget(identity, result, diagnostics, started)

    def save_budget(self, identity, result, diagnostics, started, *, cache_key=None):
        diagnostics["elapsedMs"] = round((time.monotonic() - started) * 1000)
        with self.connection.transaction():
            saved = self.connection.execute("""
                UPDATE tasks SET result = ?, finished = 1, budget_diagnostics = ?
                WHERE client_id = ? AND task_id = ? AND result IS NULL
            """, (json.dumps(result, ensure_ascii=False), json.dumps(diagnostics, ensure_ascii=False), *identity))
            if saved.rowcount and cache_key is not None:
                self.budget_cache.remember_result(identity[0], cache_key, identity[1])

    def attraction_exclusions(self, client_id, destination, excluded):
        if not excluded:
            return excluded, []
        rows = self.connection.execute(
            "SELECT result FROM tasks WHERE client_id = ? AND operation = 'recommendations' AND result LIKE ? "
            "ORDER BY created_at DESC",
            (client_id, '%"attractions"%'),
        ).fetchall()
        names = {}
        for (result,) in rows:
            for item in json.loads(result).get("results", {}).get("attractions", {}).get("items", []):
                if item["objectId"] in excluded:
                    names[item["objectId"]] = item["name"]
            if names.keys() >= excluded:
                break
        return excluded | {place_key(destination, name) for name in names.values()}, sorted(set(names.values()))

    async def run_attractions(self, identity, body):
        request = RecommendationsRequest.model_validate(body)
        destination = self.destination_for(request)
        excluded, shown_names = set(request.excludedObjectIds or ()), []
        if self.configured and destination:
            excluded, shown_names = self.attraction_exclusions(identity[0], destination, excluded)
        fingerprint = attraction_fingerprint(request, destination, excluded, shown_names,
                                             deepseek=self.configured, geoapify=bool(self.geoapify_key))
        client_id, task_id = identity
        async with self.attraction_cache.lock(client_id, fingerprint):
            cached = self.attraction_cache.get(client_id, fingerprint)
            if cached:
                source_task_id, result = cached
                result["taskId"] = task_id
                with self.connection.transaction():
                    saved = self.save_result(identity, result)
                    if saved:
                        self.preferences.reuse(client_id, source_task_id, task_id)
                if saved:
                    logger.info("Attraction cache hit task_id=%r source_task_id=%r", task_id, source_task_id)
                return

            result, cacheable = await self.search_attractions(identity, body, request, destination, excluded, shown_names)
            with self.connection.transaction():
                stored = (self.save_result(identity, result) and cacheable
                          and self.attraction_cache.remember(client_id, fingerprint, task_id))
            if stored:
                logger.info("Attraction cache stored task_id=%r", task_id)

    async def search_attractions(self, identity, body, request, destination, excluded, shown_names):
        cacheable = False
        try:
            await self.analyze_preferences(identity, body, timeout=10)
            refined = request.refinement is not None
            conditions = self.preferences.conditions(*identity, category="attractions", refined=refined)
            preferences_ready = conditions is not None or not self.configured
            if conditions is None and refined:
                conditions = self.preferences.conditions(*identity, category="attractions", refined=False)
            conditions = [condition for condition in conditions or ()
                          if condition["role"] != "note" and not condition["ambiguous"]]
            items, exhausted, error = [], False, None
            web_failed = False
            if self.configured and destination:
                items, web_failed = await discover_web(self.provider, destination, request, conditions, excluded, shown_names)
            if len(items) < request.count and (self.geoapify_key or not self.configured or not destination):
                fallback, exhausted, error = await discover(self.external, self.geoapify_key, destination, request)
                if destination:
                    seen = {place_key(destination, item["name"]) for item in items} | set(request.excludedObjectIds or ())
                    fallback = [item for item in fallback if place_key(destination, item["name"]) not in seen]
                items.extend(await rank_places(self.provider, fallback, conditions))
            if self.configured:
                # The web has no enumerable last page, even when the map fallback is exhausted.
                exhausted = False
            if web_failed and not items and error is None:
                error = {"code": "ATTRACTION_WEB_UNAVAILABLE", "message": "DeepSeek не завершил поиск мест. Попробуйте ещё раз."}
            cacheable = bool(items and error is None and not web_failed and preferences_ready)
        except Exception:
            logger.exception("Attraction search failed internally")
            items, exhausted = [], False
            error = {"code": "ATTRACTION_INTERNAL", "message": "Не удалось завершить подбор мест. Попробуйте ещё раз."}
        batch = {
            "status": ("partial" if items else "failed") if error else "succeeded",
            "items": items[:request.count],
            "hasMore": None if error else True if len(items) > request.count else False if exhausted else None,
        }
        if error:
            batch["error"] = error
        return {"taskId": identity[1], "event": "recommendations.finished", "results": {"attractions": batch}}, cacheable

    def runnable_hotels(self):
        return self.connection.execute("""
            SELECT client_id, task_id FROM tasks WHERE hotel_job = 1 AND result IS NULL
              AND (hotel_expires_at IS NULL OR hotel_expires_at <= ?)
              AND created_at <= ?
            ORDER BY created_at LIMIT ?
        """, (int(time.time()), int(time.time()) - 2, SLOTS)).fetchall()

    def claim_hotels(self, identity, lease):
        db = self.connection
        now = int(time.time())
        with db.transaction():
            slot = db.execute("""
                SELECT slot FROM hotel_worker_slots WHERE expires_at <= ? ORDER BY slot LIMIT 1
            """ + (" FOR UPDATE SKIP LOCKED" if db.postgres else ""), (now,)).fetchone()
            if slot is None:
                return None
            expiry = now + LEASE_SECONDS
            row = db.execute("""
                UPDATE tasks SET hotel_lease = ?, hotel_expires_at = ?, hotel_started = COALESCE(hotel_started, ?)
                WHERE client_id = ? AND task_id = ? AND result IS NULL
                  AND (hotel_expires_at IS NULL OR hotel_expires_at <= ?)
                RETURNING hotel_started
            """, (lease, expiry, int(time.time() * 1000), *identity, now)).fetchone()
            if row is None:
                return None
            db.execute("UPDATE hotel_worker_slots SET lease = ?, expires_at = ? WHERE slot = ?", (lease, expiry, slot[0]))
            return row[0]

    async def renew_hotel_lease(self, identity, lease, worker):
        while True:
            await asyncio.sleep(LEASE_SECONDS / 3)
            now = int(time.time())
            expiry = now + LEASE_SECONDS
            with self.connection.transaction():
                slot = self.connection.execute(
                    "UPDATE hotel_worker_slots SET expires_at = ? WHERE lease = ? AND expires_at > ?",
                    (expiry, lease, now),
                )
                task = self.connection.execute("""
                    UPDATE tasks SET hotel_expires_at = ? WHERE client_id = ? AND task_id = ?
                    AND hotel_lease = ? AND hotel_expires_at > ?
                """, (expiry, *identity, lease, now))
            if not slot.rowcount or not task.rowcount:
                worker.cancel()
                return

    async def run_hotels(self, identity, body):
        lease = uuid4().hex
        started = self.claim_hotels(identity, lease)
        if started is None:
            return
        started = started / 1000 if started >= 10**12 else started
        heartbeat = asyncio.create_task(self.renew_hotel_lease(identity, lease, asyncio.current_task()))
        search, error, exhausted = None, None, False
        request = RecommendationsRequest.model_validate(body)
        destination = self.destination_for(request)
        try:
            try:
                async with asyncio.timeout(started + JOB_SECONDS - time.time()) as deadline:
                    conditions = []
                    if request.trip.startDate != request.trip.endDate:
                        await self.preferences.run(*identity, body)
                        conditions = self.preferences.conditions(*identity, category="hotels",
                                                                 refined=request.refinement is not None)
                        if conditions is None:
                            raise SearchInterrupted("preferences")
                    else:
                        self.preferences.finish_task(*identity, "empty", 0, None)
                    if destination is None:
                        raise SearchInterrupted("destination")
                    tools = HotelTools(self.connection, self.provider, self.external, identity, lease, deadline.when(), self.hotel_profile)
                    search = HotelSearch(self.hotels, tools, self.configured, destination, request, conditions, self.geoapify_key)
                    error, exhausted = await search.run()
            except TimeoutError:
                error = "timeout"
                if search:
                    search.record_stop(BudgetStop(search.tools.stage, "time", JOB_SECONDS * 1000, JOB_SECONDS * 1000, 0))
                self.preferences.finish_task(*identity, "failed", 0, error)
            except SearchInterrupted as failure:
                error = failure.code
                if search:
                    search.record_stop(failure)
            except Exception:
                logger.exception("Hotel search failed internally")
                error = "internal"
                self.preferences.finish_task(*identity, "failed", 0, error)
            if search and search.matches and self.hotel_enrichment:
                remaining = min(18, search.tools.deadline - time.monotonic())
                if remaining > 0:
                    try:
                        async with asyncio.timeout(remaining):
                            await HotelEnrichment(search).run()
                    except (TimeoutError, SearchInterrupted):
                        pass
            result = result_for(identity[1], request.count, search.matches if search else [], error, exhausted,
                                search.stop_message(error) if search else None)
            diagnostics = search.diagnostics(error) if search else {"error": error, "hotels": [], "catalogLookups": 0,
                                                                     "catalogMatches": 0}
            diagnostics["elapsedMs"] = max(0, round((time.time() - started) * 1000))
            with self.connection.transaction():
                saved = self.connection.execute("""
                    UPDATE tasks SET result = ?, finished = 1, hotel_lease = NULL, hotel_expires_at = NULL
                    WHERE client_id = ? AND task_id = ? AND hotel_lease = ? AND hotel_expires_at > ? AND result IS NULL
                """, (json.dumps(result, ensure_ascii=False), *identity, lease, int(time.time())))
                if saved.rowcount:
                    self.connection.execute("""
                        INSERT INTO hotel_diagnostics (client_id, task_id, initial_catalog, outcome) VALUES (?, ?, '{}', ?)
                        ON CONFLICT(client_id, task_id) DO UPDATE SET outcome = excluded.outcome
                    """, (*identity, json.dumps(diagnostics, ensure_ascii=False)))
        finally:
            heartbeat.cancel()
            await asyncio.gather(heartbeat, return_exceptions=True)
            with self.connection.transaction():
                self.connection.execute("UPDATE hotel_worker_slots SET lease = NULL, expires_at = 0 WHERE lease = ?", (lease,))
                self.connection.execute("""
                    UPDATE tasks SET hotel_lease = NULL, hotel_expires_at = NULL
                    WHERE client_id = ? AND task_id = ? AND hotel_lease = ?
                """, (*identity, lease))

    def summary(self, client_id: str) -> dict:
        total, pending = self.connection.execute(
            "SELECT COUNT(*), COUNT(*) - COUNT(result) FROM tasks WHERE client_id = ?", (client_id,)
        ).fetchone()
        return {"total": total, "pending": pending}

    def recent(self, client_id: str) -> list[dict]:
        rows = self.connection.execute(
            "SELECT task_id, operation, created_at, CASE WHEN result IS NULL THEN 'pending' ELSE 'completed' END FROM tasks WHERE client_id = ? "
            "ORDER BY created_at DESC, task_id DESC LIMIT 30",
            (client_id,),
        )
        return [
            {"taskId": task_id, "operation": operation, "createdAt": created_at, "status": status}
            for task_id, operation, created_at, status in rows
        ]


def build_result(task_id: str, operation: str, body: dict, *, historical: bool) -> dict:
    if operation == "recommendations":
        targets = body["targets"]
        # Recover jobs accepted before the request was limited to one category.
        if isinstance(targets, dict):
            requests = {
                kind: {"taskId": task_id, "trip": body["trip"], "targets": kind,
                       "refinement": None, "excludedObjectIds": None, **settings}
                for kind, settings in targets.items()
            }
        else:
            requests = {targets: body}
        return {
            "taskId": task_id,
            "event": "recommendations.finished",
            "results": {kind: build_recommendation_result(request, historical=historical)
                        for kind, request in requests.items()},
        }

    try:
        hotel = body.get("selectedHotel")
        if isinstance(hotel, dict):
            hotel.pop("tariff", None)
        return mock_results.budget(BudgetRequest.model_validate(body))
    except Exception:
        logger.exception("Budget task %r failed", task_id)
        return failed_budget(task_id, "BUDGET_ESTIMATE_FAILED", "Mock budget failed")


def build_recommendation_result(body: dict, *, historical: bool) -> dict:
    try:
        return mock_results.recommendations(RecommendationsRequest.model_validate(body), historical=historical)
    except Exception:
        logger.exception("Recommendations task %r failed", body["taskId"])
        return {
            "status": "failed",
            "items": [],
            "hasMore": None,
            "error": {"code": "RECOMMENDATIONS_FAILED", "message": "Mock search failed"},
        }
