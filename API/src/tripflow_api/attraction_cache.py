import asyncio
import hashlib
import json
import time
from weakref import WeakValueDictionary

from .database import Database
from .preference_model import MODEL, PROMPT_VERSION
from .preferences import encode


ATTRACTION_CACHE_SECONDS = 30 * 60
# Increment when the search changes and previous batches should expire immediately.
CACHE_VERSION = 4


def attraction_fingerprint(request, destination, excluded, shown_names, *, deepseek: bool, geoapify: bool) -> str:
    inputs = request.model_dump(mode="json", exclude={"taskId", "targetHotelTotalRub"})
    for field in ("startDate", "endDate", "budgetRub"):
        inputs["trip"].pop(field, None)
    if destination:
        inputs["trip"].pop("destinationId", None)
        inputs["trip"]["destination"] = destination.model_dump(mode="json")
    data = [CACHE_VERSION, MODEL, PROMPT_VERSION, deepseek, geoapify, inputs, sorted(excluded), shown_names]
    return hashlib.sha256(encode(data).encode("utf-8")).hexdigest()


class AttractionCache:
    def __init__(self, db: Database):
        self.db = db
        self.locks = WeakValueDictionary()
        db.execute("""
            CREATE TABLE IF NOT EXISTS attraction_result_cache (
                client_id TEXT NOT NULL, fingerprint TEXT NOT NULL, task_id TEXT NOT NULL, expires_at BIGINT NOT NULL,
                PRIMARY KEY (client_id, fingerprint),
                FOREIGN KEY (client_id, task_id) REFERENCES tasks(client_id, task_id) ON DELETE CASCADE
            )
        """)
        db.execute("CREATE INDEX IF NOT EXISTS attraction_cache_expiry ON attraction_result_cache(expires_at)")

    def lock(self, client_id: str, fingerprint: str) -> asyncio.Lock:
        key = (client_id, fingerprint)
        lock = self.locks.get(key)
        if lock is None:
            lock = self.locks[key] = asyncio.Lock()
        return lock

    def get(self, client_id: str, fingerprint: str) -> tuple[str, dict] | None:
        row = self.db.execute("""
            SELECT cache.task_id, tasks.result
            FROM attraction_result_cache cache JOIN tasks
              ON tasks.client_id = cache.client_id AND tasks.task_id = cache.task_id
            WHERE cache.client_id = ? AND cache.fingerprint = ? AND cache.expires_at > ?
        """, (client_id, fingerprint, int(time.time()))).fetchone()
        if row and row[1]:
            return row[0], json.loads(row[1])
        return None

    def remember(self, client_id: str, fingerprint: str, task_id: str, *, empty=False) -> bool:
        now = int(time.time())
        saved = self.db.execute("""
            INSERT INTO attraction_result_cache (client_id, fingerprint, task_id, expires_at) VALUES (?, ?, ?, ?)
            ON CONFLICT (client_id, fingerprint) DO UPDATE SET task_id = excluded.task_id, expires_at = excluded.expires_at
            WHERE attraction_result_cache.expires_at <= ?
        """, (client_id, fingerprint, task_id, now + (120 if empty else ATTRACTION_CACHE_SECONDS), now))
        return bool(saved.rowcount)

    def prune(self) -> None:
        self.db.execute("DELETE FROM attraction_result_cache WHERE expires_at <= ?", (int(time.time()),))
