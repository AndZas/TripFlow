"""Private portal observations. Task payloads and public responses stay unchanged."""
import json
import logging
import time
from collections import Counter
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from math import ceil

logger = logging.getLogger("uvicorn.error")
KINDS = ("hotels", "attractions", "budget")
FIELDS = ("price", "address", "coordinates", "imageUrl")


def initialize(db):
    db.execute("""CREATE TABLE IF NOT EXISTS portal_task_metrics (
        client_id TEXT NOT NULL, task_id TEXT NOT NULL, recorded_at BIGINT NOT NULL,
        sample TEXT NOT NULL, PRIMARY KEY (client_id, task_id)
    )""")
    db.execute("CREATE INDEX IF NOT EXISTS portal_metrics_expiry ON portal_task_metrics(recorded_at)")
    db.execute("CREATE INDEX IF NOT EXISTS tasks_by_date ON tasks(created_at DESC)")


@dataclass
class Observation:
    calls: int = 0
    model: int = 0
    reported: int = 0
    tokens: int = 0
    result: dict | None = None
    cached: bool = False


_active = ContextVar("portal_observation", default=None)


async def count_request(request):
    current = _active.get()
    if current is not None:
        current.calls += 1
        if request.url.path.endswith("/chat/completions"):
            current.model += 1


def count_tokens(usage):
    current = _active.get()
    if current is None:
        return
    total = usage.get("totalTokens")
    if total is None and "inputTokens" in usage and "outputTokens" in usage:
        total = usage["inputTokens"] + usage["outputTokens"]
    if total is not None:
        current.reported += 1
        current.tokens += total


def completed(result, cached=False):
    current = _active.get()
    if current is not None:
        current.result = result
        current.cached = cached


def describe(body, result):
    trip = body.get("trip") or {}
    dest = trip.get("destination") or {}
    kind = body.get("targets") if "results" in result else "budget"
    if kind not in KINDS:
        return None
    batch = result["results"][kind] if kind != "budget" else result
    items = batch.get("items") or []
    return {
        "kind": kind, "city": dest.get("city") or trip.get("destinationId") or "—",
        "country": dest.get("countryCode"), "status": batch["status"],
        "error": (batch.get("error") or {}).get("code"),
        "wanted": body.get("count") or 0, "found": len(items),
        "fields": {key: sum(item.get(key) is not None and item[key] != "" for item in items) for key in FIELDS},
        "filters": {"travelers": trip.get("travelers"), "budget": trip.get("budgetRub"),
                    "start": trip.get("startDate"), "end": trip.get("endDate"),
                    "limit": body.get("maxTotalRub"), "target": body.get("targetHotelTotalRub"),
                    "excluded": len(body.get("excludedObjectIds") or []),
                    "preferences": bool(trip.get("preferences")), "refined": bool(body.get("refinement"))},
    }


@contextmanager
def observe(db, identity, body):
    current = Observation()
    token = _active.set(current)
    started = time.monotonic()
    try:
        yield
    finally:
        _active.reset(token)
    # Only the worker that committed the result records the sample. Telemetry
    # failures must never roll back a result or cause the job to be retried.
    if current.result is not None:
        try:
            sample = describe(body, current.result)
            if sample:
                sample.update(ms=round((time.monotonic() - started) * 1000), cached=current.cached,
                              calls=current.calls, model=current.model, reported=current.reported, tokens=current.tokens)
                db.execute("""INSERT INTO portal_task_metrics (client_id, task_id, recorded_at, sample)
                              VALUES (?, ?, ?, ?) ON CONFLICT (client_id, task_id) DO NOTHING""",
                           (*identity, int(time.time()), json.dumps(sample, ensure_ascii=False)))
        except Exception:
            logger.exception("Could not save portal observation")


def aggregate(samples):
    times = sorted(s["ms"] for s in samples if "ms" in s)
    cold = [s["ms"] for s in samples if s.get("cached") is False]
    warm = [s["ms"] for s in samples if s.get("cached") is True]
    def mean(values):
        return round(sum(values) / len(values), 1) if values else None
    return {
        "tasks": len(samples), "measured": len(times), "cached": len(warm),
        "meanMs": mean(times), "freshMs": mean(cold), "cachedMs": mean(warm),
        "p95Ms": times[ceil(.95 * len(times)) - 1] if times else None,
        "failed": sum(s["status"] == "failed" for s in samples),
        "partial": sum(s["status"] == "partial" for s in samples),
        "fields": {key: sum(s["fields"][key] for s in samples) for key in FIELDS},
        **{key: sum(s.get(key, 0) for s in samples)
           for key in ("wanted", "found", "calls", "tokens", "model", "reported")},
    }


def issues(sample):
    reasons = []
    if sample["status"] in ("failed", "partial"):
        reasons.append(sample["status"])
    if sample["found"] < sample["wanted"]:
        reasons.append("few")
    if sample["found"] and sum(sample["fields"].values()) * 4 < sample["found"] * len(FIELDS) * 3:
        reasons.append("sparse")
    if sample.get("ms", 0) >= 60000:
        reasons.append("slow")
    return reasons


def dashboard(db, client_id, hours, kind, reason, offset, city=None):
    hour = int(time.time()) // 3600
    start = hour - hours + 1
    scope = " AND client_id = ?" if client_id is not None else ""
    client = (client_id,) if client_id is not None else ()
    usage = db.execute("""SELECT hour, SUM(submissions), SUM(polls), SUM(errors) FROM api_usage_hours
                          WHERE hour BETWEEN ? AND ?""" + scope + " GROUP BY hour", (start, hour, *client))
    series = {h: [int(posts), int(polls), int(errors)] for h, posts, polls, errors in usage}
    history = [[h * 3600, *series.get(h, [0, 0, 0])] for h in range(start, hour + 1)]
    # For older jobs recover quality from the saved response. Never treat
    # missing timings or provider usage as measured zeroes.
    rows = db.execute("""SELECT t.created_at, t.task_id, t.client_id, m.sample,
                                CASE WHEN m.sample IS NULL THEN t.payload END,
                                CASE WHEN m.sample IS NULL THEN t.result END
                         FROM tasks t LEFT JOIN portal_task_metrics m
                         ON t.client_id=m.client_id AND t.task_id=m.task_id
                         WHERE t.created_at >= ? AND t.created_at < ? AND t.result IS NOT NULL"""
                      + (" AND t.client_id = ?" if client else "")
                      + " ORDER BY t.created_at DESC, t.task_id, t.client_id",
                      (start * 3600, (hour + 1) * 3600, *client))
    cities = Counter()
    samples, events = [], []
    total = 0
    for created, task_id, owner, raw, payload, result in rows:
        try:
            sample = json.loads(raw) if raw else describe(json.loads(payload), json.loads(result))
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
        if not sample:
            continue
        samples.append(sample)
        reasons = issues(sample)
        if not reasons or (kind and sample["kind"] != kind) or (reason and reason not in reasons):
            continue
        location = " · ".join(filter(None, (sample["city"], sample["country"])))
        cities[location] += 1
        if city and city != location:
            continue
        if offset <= total < offset + 10:
            events.append(dict(sample, created=created, taskId=task_id, reasons=reasons,
                               account=owner[:8] if client_id is None else None))
        total += 1
    return {"scope": "all" if client_id is None else "mine", "history": history,
            "summary": aggregate(samples),
            "groups": {key: aggregate([s for s in samples if s["kind"] == key]) for key in KINDS},
            "events": events, "total": total, "cities": cities.most_common(100)}
