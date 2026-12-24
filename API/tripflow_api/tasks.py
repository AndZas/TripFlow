import asyncio
import json
import logging
import os
import time
from uuid import uuid4

import httpx

from . import mock_results, portal_metrics
from .attraction_cache import AttractionCache, attraction_fingerprint
from .attraction_web import discover_web, place_key
from .attractions import discover, excluded_place_categories, page_images, rank_places
from .budget import BudgetError, estimate, failed_budget
from .budget_cache import BudgetCache, budget_fingerprint
from .database import Database
from .hotel_catalog import HotelCatalog, proximity
from .hotel_enrichment import HotelEnrichment
from .hotel_evidence import Exchange
from .hotel_tools import (FX_URL, GLOBAL_FX_URL, BudgetStop, HotelTools, JOB_SECONDS, SLOTS, SearchInterrupted,
                          fetch_fx, fetch_global_fx, initialize_attempts, search_profile)
from .hotels import MIN_ROOM_NIGHT_RUB, HotelSearch, result_for
from .preference_model import INPUT_LIMIT, AnalysisError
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
        self.fx_lock = asyncio.Lock()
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
            portal_metrics.initialize(connection)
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
        self.connection.execute("DELETE FROM portal_task_metrics WHERE recorded_at < ?", ((hour - USAGE_DAYS * 24) * 3600,))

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
            with portal_metrics.observe(self.connection, identity, body):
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

    async def exchange_rates(self):
        return await self.cached_exchange_rates(FX_URL, fetch_fx)

    async def global_exchange_rates(self):
        return await self.cached_exchange_rates(GLOBAL_FX_URL, fetch_global_fx)

    async def cached_exchange_rates(self, source, loader):
        async with self.fx_lock:
            now = int(time.time())
            cached = self.connection.execute("SELECT document, received_at FROM hotel_fx_cache WHERE source = ?",
                                             (source,)).fetchone()
            if cached and cached[1] >= now - 6 * 3600:
                return json.loads(cached[0])
            try:
                document = await loader(self.external)
            except SearchInterrupted:
                if cached and cached[1] >= now - 3 * 86400:
                    return json.loads(cached[0])
                raise
            self.connection.execute("""
                INSERT INTO hotel_fx_cache (source, received_at, document) VALUES (?, ?, ?)
                ON CONFLICT(source) DO UPDATE SET received_at = excluded.received_at, document = excluded.document
                WHERE hotel_fx_cache.received_at <= excluded.received_at
            """, (source, now, json.dumps(document)))
            return document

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
            if len(request.trip.preferences or "") > INPUT_LIMIT:
                raise BudgetError("preferences_too_long")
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
                        request, destination, region, self.provider, Exchange(self.exchange_rates, self.global_exchange_rates),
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
                "preferences_too_long": "Текст пожеланий слишком длинный для расчёта сметы.",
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
            if saved.rowcount:
                portal_metrics.completed(result, "reusedFromTaskId" in diagnostics)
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
        if destination:
            excluded, shown_names = self.attraction_exclusions(identity[0], destination, excluded)
        fingerprint = attraction_fingerprint(request, destination, excluded, shown_names,
                                             deepseek=self.configured, geoapify=bool(self.geoapify_key))
        client_id, task_id = identity
        async with self.attraction_cache.lock(client_id, fingerprint):
            if self.load(*identity)[2] is not None:
                return
            cached = self.attraction_cache.get(client_id, fingerprint)
            if cached:
                source_task_id, result = cached
                result["taskId"] = task_id
                with self.connection.transaction():
                    saved = self.save_result(identity, result)
                    if saved:
                        portal_metrics.completed(result, True)
                        self.preferences.reuse(client_id, source_task_id, task_id)
                if saved:
                    logger.info("Attraction cache hit task_id=%r source_task_id=%r", task_id, source_task_id)
                return

            result, cacheable = await self.search_attractions(identity, body, request, destination, excluded, shown_names)
            with self.connection.transaction():
                saved = self.save_result(identity, result)
                if saved:
                    portal_metrics.completed(result)
                stored = (saved and cacheable
                          and self.attraction_cache.remember(client_id, fingerprint, task_id,
                                                             empty=not result["results"]["attractions"]["items"]))
            if stored:
                logger.info("Attraction cache stored task_id=%r", task_id)

    async def search_attractions(self, identity, body, request, destination, excluded, shown_names):
        cacheable = False
        try:
            if destination is None:
                self.preferences.finish_task(*identity, "failed", 0, "destination")
                batch = {"status": "failed", "items": [], "hasMore": None,
                         "error": {"code": "ATTRACTION_DESTINATION", "message": "Координаты направления не найдены."}}
                return {"taskId": identity[1], "event": "recommendations.finished", "results": {"attractions": batch}}, False
            if any(len(text or "") > INPUT_LIMIT for text in (request.trip.preferences, request.refinement)):
                self.preferences.finish_task(*identity, "failed", 0, "input_too_long")
                batch = {"status": "failed", "items": [], "hasMore": None,
                         "error": {"code": "ATTRACTION_PREFERENCES", "message": "Текст пожеланий или уточнений слишком длинный."}}
                return {"taskId": identity[1], "event": "recommendations.finished", "results": {"attractions": batch}}, False
            await self.analyze_preferences(identity, body, timeout=10)
            refined = request.refinement is not None
            conditions = self.preferences.conditions(*identity, category="attractions", refined=refined)
            preferences_ready = conditions is not None or not self.configured
            if conditions is None and refined:
                conditions = self.preferences.conditions(*identity, category="attractions", refined=False)
            conditions = [condition for condition in conditions or ()
                          if condition["role"] != "note" and not condition["ambiguous"]]
            banned_categories = excluded_place_categories(conditions)
            items, exhausted, error = [], False, None
            web_failed = False
            blocked = set()
            if self.configured:
                fallback_task = None

                def fallback_ready(blocked):
                    if conditions or fallback_task is None or not fallback_task.done() or fallback_task.cancelled() or fallback_task.exception() is not None:
                        return False
                    return sum(place_key(destination, item["name"]) not in blocked
                               and (request.maxTotalRub is None or item["price"] is not None)
                               for item in fallback_task.result()[0]) >= request.count

                web = discover_web(self.provider, destination, request, conditions, excluded, shown_names,
                                   Exchange(self.exchange_rates, self.global_exchange_rates), fallback_ready)
                if self.geoapify_key:
                    web_task = asyncio.create_task(web)
                    try:
                        # Start the cheap map fallback while a slower web search is still in flight.
                        done, _ = await asyncio.wait((web_task,), timeout=0.25)
                        if done and sum(item["category"] not in banned_categories and (
                            bool(conditions) or request.maxTotalRub is None or item["price"] is not None
                        ) for item in web_task.result()[0]) >= request.count:
                            items, web_failed, blocked = web_task.result()
                            fallback, fallback_error = [], None
                        else:
                            fallback_task = asyncio.create_task(discover(self.external, self.geoapify_key, destination, request, excluded, banned_categories))
                            (items, web_failed, blocked), (fallback, exhausted, fallback_error) = await asyncio.gather(web_task, fallback_task)
                    finally:
                        active = [task for task in (web_task, fallback_task) if task is not None]
                        for task in active:
                            if not task.done():
                                task.cancel()
                        await asyncio.gather(*active, return_exceptions=True)
                else:
                    items, web_failed, blocked = await web
                    fallback, fallback_error = [], None
            else:
                fallback, exhausted, fallback_error = await discover(self.external, self.geoapify_key, destination, request, excluded, banned_categories)
            items = [item for item in items if item["category"] not in banned_categories]
            web_items = {place_key(destination, item["name"]): item for item in items}
            for item in fallback:
                existing = web_items.get(place_key(destination, item["name"]))
                if existing:
                    a, b = existing.get("coordinates"), item.get("coordinates")
                    if a and b and proximity(a["latitude"], a["longitude"], b["latitude"], b["longitude"]) > 0.3:
                        continue
                    for field in ("address", "coordinates", "imageUrl", "price"):
                        if existing.get(field) is None and item.get(field) is not None:
                            existing[field] = item[field]
            seen = set(web_items) | excluded | blocked
            fallback = [item for item in fallback if place_key(destination, item["name"]) not in seen]
            if not conditions and request.maxTotalRub is not None:
                # With a stated ceiling, confirmed affordable places take precedence. Keep unpriced
                # places as a fallback whenever the verified priced pool cannot fill the package.
                items = sorted([*items, *fallback], key=lambda item: item["price"] is None)
                if len(items) < request.count:
                    error = fallback_error
            elif len(items) < request.count:
                items.extend(await rank_places(self.provider, fallback, conditions))
                error = fallback_error
            if self.configured:
                # The web has no enumerable last page, even when the map fallback is exhausted.
                exhausted = False
            if web_failed and not items and error is None:
                error = {"code": "ATTRACTION_WEB_UNAVAILABLE", "message": "DeepSeek не завершил поиск мест. Попробуйте ещё раз."}
            if items:
                items = await page_images(self.external, items, destination, request.count)
            cacheable = error is None and not web_failed and preferences_ready and (
                bool(items) or exhausted or (self.configured and fallback_error is None and request.maxTotalRub == 0))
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
                remaining = started + JOB_SECONDS - time.time()
                finish = time.monotonic() + remaining
                async with asyncio.timeout(remaining - (7 if self.hotel_enrichment else 0)):
                    trip = request.trip
                    nights = (trip.endDate - trip.startDate).days
                    ceiling = min(trip.budgetRub, request.maxTotalRub) if request.maxTotalRub is not None else trip.budgetRub
                    if destination is None:
                        raise SearchInterrupted("destination")
                    if not nights or request.maxTotalRub == 0:
                        exhausted = True
                        self.preferences.finish_task(*identity, "empty", 0, None)
                    elif ceiling < MIN_ROOM_NIGHT_RUB * trip.travelers * nights:
                        raise SearchInterrupted("budget_too_low")
                    elif any(len(text or "") > INPUT_LIMIT for text in (trip.preferences, request.refinement)):
                        raise SearchInterrupted("preferences")
                    else:
                        await self.preferences.run(*identity, body)
                        conditions = self.preferences.conditions(*identity, category="hotels",
                                                                 refined=request.refinement is not None)
                        if conditions is None:
                            raise SearchInterrupted("preferences")
                        tools = HotelTools(self.connection, self.provider, self.external, identity, lease, finish, self.hotel_profile)
                        search = HotelSearch(self.hotels, tools, self.configured, destination, request, conditions, self.geoapify_key)
                        search.enrichment = self.hotel_enrichment
                        error, exhausted = await search.run()
            except TimeoutError:
                error = "timeout"
                if search:
                    search_limit = (JOB_SECONDS - (7 if self.hotel_enrichment else 0)) * 1000
                    search.record_stop(BudgetStop(search.tools.stage, "time", search_limit, search_limit, 0))
                else:
                    self.preferences.finish_task(*identity, "failed", 0, error)
            except SearchInterrupted as failure:
                error = failure.code
                if search:
                    search.record_stop(failure)
                else:
                    self.preferences.finish_task(*identity, "failed", 0, error)
            except Exception:
                logger.exception("Hotel search failed internally")
                error = "internal"
                self.preferences.finish_task(*identity, "failed", 0, error)
            if search and search.matches and self.hotel_enrichment and not search.reused_task:
                remaining = min(7, search.tools.deadline - time.monotonic())
                if remaining > 0:
                    try:
                        async with asyncio.timeout(remaining):
                            await HotelEnrichment(search).run()
                    except (TimeoutError, SearchInterrupted):
                        pass
                    except Exception:
                        logger.exception("Optional hotel enrichment failed for %r", identity[1])
            result = result_for(identity[1], request.count, search.matches if search else [], error, exhausted,
                                search.stop_message(error) if search else None)
            diagnostics = search.diagnostics(error) if search else {"error": error, "hotels": [], "catalogLookups": 0,
                                                                     "catalogMatches": 0, "priced": 0}
            diagnostics["elapsedMs"] = max(0, round((time.time() - started) * 1000))
            if search and search.reused_task:
                diagnostics["reusedFromTaskId"] = search.reused_task
            with self.connection.transaction():
                saved = self.connection.execute("""
                    UPDATE tasks SET result = ?, finished = 1, hotel_lease = NULL, hotel_expires_at = NULL
                    WHERE client_id = ? AND task_id = ? AND hotel_lease = ? AND hotel_expires_at > ? AND result IS NULL
                """, (json.dumps(result, ensure_ascii=False), *identity, lease, int(time.time())))
                if saved.rowcount:
                    portal_metrics.completed(result, "reusedFromTaskId" in diagnostics)
                    if search:
                        search.remember_batch(error, exhausted)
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
