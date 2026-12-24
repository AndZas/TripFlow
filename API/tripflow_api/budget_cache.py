import asyncio
import hashlib
import json
import time
from weakref import WeakValueDictionary

from .budget import PROMPT
from .budget_rates import RATE_PROMPT
from .preference_model import MODEL
from .preferences import encode


RESULT_SECONDS = 30 * 60
# Web rates include the exchange rate used for conversion.
RATE_SECONDS = 6 * 3600
CACHE_VERSION = 2


def fingerprint(*data):
    return hashlib.sha256(encode([CACHE_VERSION, MODEL, *data]).encode("utf-8")).hexdigest()


def budget_fingerprint(request, destination, region, breakfast):
    # Selection costs are added outside Python. Only the confirmed breakfast
    # inclusion can change the expense plan for an otherwise identical trip.
    inputs = request.model_dump(mode="json", exclude={"taskId", "selectedAttractions", "selectedHotel"})
    inputs["trip"].pop("destinationId", None)
    inputs["trip"]["destination"] = destination.model_dump(mode="json")
    return fingerprint(PROMPT, RATE_PROMPT, inputs, region, breakfast)


class BudgetCache:
    def __init__(self, db):
        self.db = db
        self.locks = WeakValueDictionary()
        db.execute("""
            CREATE TABLE IF NOT EXISTS budget_result_cache (
                client_id TEXT NOT NULL, fingerprint TEXT NOT NULL, task_id TEXT NOT NULL, expires_at BIGINT NOT NULL,
                PRIMARY KEY (client_id, fingerprint),
                FOREIGN KEY (client_id, task_id) REFERENCES tasks(client_id, task_id) ON DELETE CASCADE
            )
        """)
        db.execute("""
            CREATE TABLE IF NOT EXISTS budget_rate_cache (
                fingerprint TEXT PRIMARY KEY, rates TEXT NOT NULL, expires_at BIGINT NOT NULL
            )
        """)

    def lock(self, client_id, key):
        identity = (client_id, key)
        if (lock := self.locks.get(identity)) is None:
            lock = self.locks[identity] = asyncio.Lock()
        return lock

    def result(self, client_id, key):
        row = self.db.execute("""
            SELECT tasks.task_id, tasks.result FROM budget_result_cache cache JOIN tasks
            USING (client_id, task_id) WHERE cache.client_id = ? AND cache.fingerprint = ? AND cache.expires_at > ?
        """, (client_id, key, int(time.time()))).fetchone()
        return (row[0], json.loads(row[1])) if row else None

    def remember_result(self, client_id, key, task_id):
        now = int(time.time())
        self.db.execute("""
            INSERT INTO budget_result_cache (client_id, fingerprint, task_id, expires_at) VALUES (?, ?, ?, ?)
            ON CONFLICT (client_id, fingerprint) DO UPDATE SET task_id = excluded.task_id, expires_at = excluded.expires_at
            WHERE budget_result_cache.expires_at <= ?
        """, (client_id, key, task_id, now + RESULT_SECONDS, now))

    async def web_rates(self, destination, region, categories, load):
        # The source request uses only geography and categories, with no account or trip details.
        key = fingerprint(RATE_PROMPT, destination.model_dump(mode="json"), region, sorted(categories))
        async with self.lock(None, key):
            now = int(time.time())
            row = self.db.execute(
                "SELECT rates FROM budget_rate_cache WHERE fingerprint = ? AND expires_at > ?", (key, now),
            ).fetchone()
            if row:
                return json.loads(row[0]), True
            rates = await load()
            if categories <= {rate["category"] for rate in rates}:
                now = int(time.time())
                self.db.execute("""
                    INSERT INTO budget_rate_cache (fingerprint, rates, expires_at) VALUES (?, ?, ?)
                    ON CONFLICT (fingerprint) DO UPDATE SET rates = excluded.rates, expires_at = excluded.expires_at
                    WHERE budget_rate_cache.expires_at <= ?
                """, (key, encode(rates), now + RATE_SECONDS, now))
            return rates, False

    def prune(self):
        now = int(time.time())
        self.db.execute("DELETE FROM budget_result_cache WHERE expires_at <= ?", (now,))
        self.db.execute("DELETE FROM budget_rate_cache WHERE expires_at <= ?", (now,))
