import json
import os
import re
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient
from hotel_fixtures import HotelProvider
from test_hotels import isolated_test_url

from src.tripflow_api.main import app, budget_examples, recommendation_examples
from src.tripflow_api.schemas import BudgetRequest


class PollingTest(unittest.TestCase):
    def setUp(self):
        self.resources = ExitStack()
        self.addCleanup(self.resources.close)
        directory = self.resources.enter_context(tempfile.TemporaryDirectory())
        self.admin = {"email": "owner@example.test", "password": "local-admin-test"}
        self.resources.enter_context(patch.dict(os.environ, {
            "TRIPFLOW_PORTAL_ADMIN_EMAIL": self.admin["email"],
            "TRIPFLOW_PORTAL_ADMIN_PASSWORD": self.admin["password"],
            "TRIPFLOW_STATE_PATH": str(Path(directory) / "tasks.sqlite3"),
            "DATABASE_URL": isolated_test_url(self.resources),
            "DEEPSEEK_API_KEY": "fixture-key", "GEOAPIFY_API_KEY": "fixture-places", "HOTEL_ENRICHMENT": "off",
        }))
        original = httpx.AsyncClient
        self.hotel_provider = HotelProvider()
        self.resources.enter_context(patch("src.tripflow_api.main.httpx.AsyncClient", side_effect=lambda **kwargs:
                                           original(transport=httpx.MockTransport(self.hotel_provider), **kwargs)))
        self.client = self.resources.enter_context(TestClient(app))
        self.client.headers["X-Portal-Request"] = "1"

    def post(self, route, body=None):
        return self.client.post("/portal/data/" + route, json=body or {})

    def login(self, user):
        self.client.cookies.clear()
        return self.post("login", user)

    def make_user(self):
        user = {"email": uuid4().hex + "@example.test", "password": "developer-test"}
        self.assertEqual(self.post("register", user).json(), {"status": "pending"})
        self.assertEqual(self.login(user).status_code, 403)
        self.assertEqual(self.login(self.admin).status_code, 200)
        users = self.client.get("/portal/data/admin/accounts").json()["accounts"]
        user_id = next(row["id"] for row in users if row["email"] == user["email"])
        return user, "admin/accounts/" + user_id

    def test_portal_loads_assets_from_the_same_release(self):
        page = self.client.get("/portal")
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.headers["Cache-Control"], "no-store")
        script = re.search(r'src="(/portal/assets/[a-f0-9]{16})/portal-boot\.js"', page.text)
        self.assertIsNotNone(script)
        prefix = script[1]
        self.assertIn(f'href="{prefix}/portal.css"', page.text)
        self.assertIn('<a href="/portal">Обновить страницу</a>', page.text)
        for asset in ("portal.css", "portal-boot.js", "portal.js", "brand.svg", "metrics.js", "card-builder.js", "preference-view.js"):
            self.assertEqual(self.client.get(f"{prefix}/{asset}").status_code, 200)

    def test_metrics_scopes_and_usage(self):
        url = "/portal/data/metrics"
        self.assertEqual(self.client.get(url).status_code, 401)
        user, route = self.make_user()
        self.assertEqual(self.post(route, {"action": "approve"}).status_code, 200)
        body = budget_examples["budget"]["value"]
        for task_id in ("owner1", "owner2", "owner2"):
            response = self.post("builder/budget", dict(body, taskId=task_id))
            self.assertEqual(response.status_code, 202)
        stats = self.client.get(url).json()
        self.assertEqual(stats["summary"]["tasks"], 2)
        self.assertEqual(stats["summary"]["cached"], 1)
        self.assertEqual(stats["summary"]["measured"], 2)
        self.assertGreater(stats["summary"]["model"], 0)
        self.assertEqual(stats["summary"]["tokens"], 200 * stats["summary"]["model"])
        self.assertEqual(sum(row[1] for row in stats["history"]), 3)
        self.assertEqual(self.login(user).status_code, 200)
        self.assertEqual(self.client.get(url + "?scope=all").status_code, 403)
        self.assertEqual(self.client.get(url + "?hours=1000").status_code, 422)
        self.assertEqual(self.client.get(url + "?client_id=owner").json()["summary"]["tasks"], 0)
        hotel = dict(recommendation_examples["hotels"]["value"], maxTotalRub=1, refinement="private text")
        response = self.post("builder/recommendations", hotel)
        self.assertEqual(response.status_code, 202)
        personal = self.client.get(url + "?reason=few&kind=hotels").json()
        self.assertEqual(personal["summary"]["tasks"], 1)
        self.assertEqual(personal["total"], 1)
        self.assertEqual(personal["events"][0]["filters"]["limit"], 1)
        self.assertEqual(personal["events"][0]["found"], 0)
        location, count = personal["cities"][0]
        self.assertEqual(count, 1)
        self.assertEqual(self.client.get(url, params={"city": location}).json()["total"], 1)
        self.assertEqual(self.client.get(url, params={"city": "Different"}).json()["total"], 0)
        self.assertEqual(self.client.get(url + "?offset=10").json()["events"], [])
        self.assertEqual(self.client.get(url + "?kind=budget").json()["total"], 0)
        self.login(self.admin)
        combined = self.client.get(url + "?scope=all&hours=168")
        self.assertEqual(combined.json()["summary"]["tasks"], 3)
        self.assertNotIn("private text", combined.text)
        self.assertNotIn(user["email"], combined.text)
        self.assertEqual(len(combined.json()["history"]), 168)
        self.assertEqual(self.client.get(url).json()["total"], 0)
        self.post(route, {"action": "promote"})
        self.login(user)
        self.assertEqual(self.client.get(url + "?scope=all").json()["summary"]["tasks"], 3)
        self.assertFalse(any("portal" in p for p in self.client.get("/openapi.json").json()["paths"]))

    def test_metrics_quality_zero_and_missing(self):
        from src.tripflow_api.portal_metrics import aggregate, describe, issues
        body = recommendation_examples["attractions"]["value"]
        batch = {"status": "succeeded", "items": [
            {"price": 0, "address": "Park", "coordinates": {"latitude": 10, "longitude": 20}},
            {"price": None, "imageUrl": "https://example.test/a.jpg"},
        ]}
        sample = describe(body, {"results": {"attractions": batch}})
        self.assertEqual(issues(sample), ["sparse"])
        self.assertEqual(sample["fields"]["price"], 1)
        summary = aggregate([sample, dict(sample, ms=0, cached=True), dict(sample, ms=60000, cached=False)])
        self.assertEqual(summary["meanMs"], 30000)
        self.assertEqual(summary["p95Ms"], 60000)
        self.assertEqual(summary["measured"], 2)
        self.assertEqual(summary["tasks"], 3)

    def test_lifecycle_and_ownership(self):
        user, route = self.make_user()
        admin_key = self.post("keys/api/issue").json()["key"]
        self.assertEqual(self.post(route, {"action": "approve"}).status_code, 200)
        self.assertEqual(self.login(user).status_code, 200)
        self.assertEqual(self.client.get("/portal/data/admin/accounts").status_code, 403)
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        paths = self.client.get("/openapi.json").json()["paths"]
        cases = [
            (endpoint, kind, example["value"])
            for endpoint in ("/v1/recommendations", "/v1/budget")
            for kind, example in paths[endpoint]["post"]["requestBody"]["content"]["application/json"]["examples"].items()
        ]
        self.assertEqual({kind for _, kind, _ in cases}, {"hotels", "attractions", "budget"})
        for endpoint, kind, example in cases:
            self.hotel_provider.attraction_web = kind == "attractions"
            previous_calls = len(self.hotel_provider.calls)
            result = self.client.post(endpoint, json=example, headers=key)
            self.assertEqual(result.status_code, 202)
            url = result.headers["Location"]
            task = self.client.get(url, headers=key).json()
            self.assertEqual(task["status"], "completed")
            if kind == "budget":
                self.assertEqual(task["result"]["status"], "succeeded")
                self.assertEqual(task["result"]["expenses"], {
                    "foodTotalRub": 4205, "localTransportTotalRub": 1935,
                    "otherExpensesTotalRub": 321, "reserveTotalRub": 8500,
                })
                self.assertEqual(self.hotel_provider.calls[previous_calls:].count("/chat/completions"), 2)
            else:
                self.assertEqual(set(task["result"]["results"]), {kind})
                items = task["result"]["results"][kind]["items"]
                self.assertTrue(items)
                self.assertTrue(all("tariff" not in item for item in items))
                if kind == "attractions":
                    self.assertEqual(items[0]["address"], "12 Karasuma Street, Kyoto, Japan")
                    self.assertEqual(items[0]["price"]["amountRub"], 500)
                    self.assertEqual(items[1]["price"]["amountRub"], 0)
                    self.assertEqual(items[0]["sourceUrl"], "https://museum.example.test/visit")
                    self.assertIsNone(task["result"]["results"][kind]["hasMore"])
                    calls = self.hotel_provider.calls[previous_calls:]
                    self.assertIn("/v1/tools/search", calls)
                    self.assertNotIn("/v2/places", calls)
            calls_before_repeat = len(self.hotel_provider.calls)
            self.assertEqual(self.client.post(endpoint, json=example, headers=key).status_code, 202)
            self.assertEqual(self.client.get(url, headers=key).json(), task)
            self.assertEqual(len(self.hotel_provider.calls), calls_before_repeat)
            self.assertEqual(self.client.get(url, headers={"X-API-Key": admin_key}).status_code, 404)
            different = dict(example, trip=dict(example["trip"], travelers=3))
            self.assertEqual(self.client.post(endpoint, json=different, headers=key).status_code, 409)
        self.assertEqual(self.client.get("/portal/data/activity").json()["summary"], {"total": 3, "pending": 0})
        self.assertEqual(self.client.get(url).status_code, 401)
        self.assertEqual(self.post("keys/api/revoke").status_code, 200)
        self.assertEqual(self.client.get(url, headers=key).status_code, 401)

    def test_builder_uses_the_signed_in_accounts_api_tasks(self):
        builder = "/portal/data/builder"
        body = dict(recommendation_examples["hotels"]["value"], taskId=uuid4().hex)
        self.assertEqual(self.client.get(builder + "/destinations").status_code, 401)
        self.assertEqual(self.client.post(builder + "/recommendations", json=body).status_code, 401)
        user, route = self.make_user()
        self.assertEqual(self.post(route, {"action": "approve"}).status_code, 200)
        self.assertEqual(self.login(user).status_code, 200)
        self.assertTrue(any(d["id"] == "ru-moscow" for d in self.client.get(builder + "/destinations").json()))
        missing_header = self.client.post(builder + "/recommendations", json=body, headers={"X-Portal-Request": ""})
        self.assertEqual(missing_header.status_code, 403)
        created = self.client.post(builder + "/recommendations", json=body)
        self.assertEqual(created.status_code, 202)
        self.assertEqual(created.headers["Location"], builder + "/tasks/" + body["taskId"])
        task = self.client.get(created.headers["Location"]).json()
        self.assertEqual(task["status"], "completed")
        self.assertIn("hotels", task["result"]["results"])

        budget = dict(budget_examples["budget"]["value"], taskId=uuid4().hex)
        estimate = self.client.post(builder + "/budget", json=budget)
        self.assertEqual(estimate.status_code, 202)
        self.assertEqual(self.client.get(estimate.headers["Location"]).json()["result"]["status"], "succeeded")
        self.assertEqual(self.client.get("/portal/data/activity").json()["summary"]["total"], 2)

        path = "/v1/tasks/" + body["taskId"]
        self.assertEqual(self.client.get(path).status_code, 401)
        key = self.post("keys/api/issue").json()["key"]
        self.assertEqual(self.client.get(path, headers={"X-API-Key": key}).json(), task)
        self.login(self.admin)
        self.assertEqual(self.client.get(created.headers["Location"]).status_code, 404)
        usage = self.client.get("/portal/data/" + route + "/activity").json()["usage"]
        self.assertEqual((usage["submissions"], usage["polls"]), (2, 3))

    def test_attraction_cache_reuses_batch_after_restart_and_expires(self):
        self.login(self.admin)
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        self.hotel_provider.attraction_web = True
        example = recommendation_examples["attractions"]["value"]

        def submit(client, **changes):
            body = {**example, "taskId": uuid4().hex, **changes}
            response = client.post("/v1/recommendations", json=body, headers=key)
            self.assertEqual(response.status_code, 202)
            task = client.get(response.headers["Location"], headers=key).json()
            self.assertEqual(task["status"], "completed")
            self.assertEqual(task["result"]["taskId"], body["taskId"])
            return task["result"]

        first = submit(self.client)
        first_batch = first["results"]["attractions"]
        self.assertTrue(first_batch["items"])
        self.assertIn("/v1/tools/search", self.hotel_provider.calls)
        calls = len(self.hotel_provider.calls)

        with TestClient(app, headers={"X-Portal-Request": "1"}) as restarted:
            with self.assertLogs("uvicorn.error", level="INFO") as logs:
                repeated = submit(restarted, excludedObjectIds=None)
            self.assertNotEqual(repeated["taskId"], first["taskId"])
            self.assertEqual(repeated["results"], first["results"])
            self.assertEqual(len(self.hotel_provider.calls), calls)
            expected_log = (
                f'Attraction cache hit task_id={repeated["taskId"]!r} source_task_id={first["taskId"]!r}'
            )
            self.assertIn(expected_log, "\n".join(logs.output))

            self.assertEqual(restarted.post("/portal/data/login", json=self.admin).status_code, 200)
            diagnostics = restarted.get(f'/portal/data/preferences/tasks/{repeated["taskId"]}').json()
            self.assertEqual(diagnostics["status"], "succeeded")
            self.assertEqual([stage["source"] for stage in diagnostics["stages"]], ["reused", "reused"])

            excluded = first_batch["items"][0]["objectId"]
            filtered = submit(restarted, excludedObjectIds=[excluded])["results"]["attractions"]
            self.assertNotIn(excluded, {item["objectId"] for item in filtered["items"]})
            self.assertGreater(len(self.hotel_provider.calls), calls)

            calls = len(self.hotel_provider.calls)
            restarted.portal.call(app.state.tasks.connection.execute, "UPDATE attraction_result_cache SET expires_at = 0")
            submit(restarted)
            self.assertGreater(len(self.hotel_provider.calls), calls)
            saved = restarted.get(f'/v1/tasks/{first["taskId"]}', headers=key).json()["result"]
            self.assertEqual(saved, first)

    def test_attraction_cache_is_account_local_and_skips_provider_failures(self):
        user, approval = self.make_user()
        owner_key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        self.assertEqual(self.post(approval, {"action": "approve"}).status_code, 200)
        self.assertEqual(self.login(user).status_code, 200)
        developer_key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        self.hotel_provider.attraction_web = True
        example = recommendation_examples["attractions"]["value"]

        def submit(key):
            response = self.client.post("/v1/recommendations", json={**example, "taskId": uuid4().hex}, headers=key)
            self.assertEqual(response.status_code, 202)
            result = self.client.get(response.headers["Location"], headers=key).json()["result"]
            return result["results"]["attractions"]

        def ids(batch):
            return [item["objectId"] for item in batch["items"]]

        web_ids = ids(submit(owner_key))
        self.assertTrue(web_ids and all(value.startswith("web-place:") for value in web_ids))
        self.hotel_provider.outages.add("/v1/tools/search")
        fallback_ids = ids(submit(developer_key))
        self.assertTrue(fallback_ids and all(not value.startswith("web-place:") for value in fallback_ids))
        self.hotel_provider.outages.clear()
        self.assertEqual(ids(submit(developer_key)), web_ids)

    def test_single_target_and_nullable_refinement_fields(self):
        self.login(self.admin)
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        endpoint = "/v1/recommendations"
        body = dict(recommendation_examples["hotels"]["value"], taskId=uuid4().hex,
                    refinement=None, excludedObjectIds=None, maxTotalRub=None)
        created = self.client.post(endpoint, json=body, headers=key)
        self.assertEqual(created.status_code, 202)
        retry = self.client.post(endpoint, json=dict(body, excludedObjectIds=[]), headers=key)
        self.assertEqual(retry.status_code, 202)

        for field in ("refinement", "excludedObjectIds"):
            incomplete = dict(body)
            del incomplete[field]
            response = self.client.post(endpoint, json=incomplete, headers=key)
            self.assertEqual(response.status_code, 422)
            self.assertIn(field, response.json()["error"]["fields"])
        for targets in ({"hotels": {"count": 2, "maxTotalRub": None}}, ["hotels", "attractions"]):
            self.assertEqual(self.client.post(endpoint, json=dict(body, targets=targets), headers=key).status_code, 422)

        first = self.client.get(created.headers["Location"], headers=key).json()["result"]["results"]["hotels"]["items"][0]
        filtered = dict(body, taskId=uuid4().hex, excludedObjectIds=[first["objectId"]])
        created = self.client.post(endpoint, json=filtered, headers=key)
        self.assertEqual(created.status_code, 202)
        items = self.client.get(created.headers["Location"], headers=key).json()["result"]["results"]["hotels"]["items"]
        self.assertEqual(len(items), 2)
        self.assertNotIn(first["objectId"], [item["objectId"] for item in items])

        places = dict(recommendation_examples["attractions"]["value"], taskId=uuid4().hex,
                      maxTotalRub=0, excludedObjectIds=["osm:way:1234"])
        created = self.client.post(endpoint, json=places, headers=key)
        self.assertEqual(created.status_code, 202)
        batch = self.client.get(created.headers["Location"], headers=key).json()["result"]["results"]["attractions"]
        self.assertEqual(batch, {"status": "succeeded", "items": [], "hasMore": None})

        budget = budget_examples["budget"]["value"]
        with_tariff = dict(budget, selectedHotel=dict(budget["selectedHotel"], tariff={"name": "Old"}))
        self.assertEqual(self.client.post("/v1/budget", json=with_tariff, headers=key).status_code, 422)

    def test_older_stored_tasks_still_available(self):
        admin_id = self.login(self.admin).json()["account"]["id"]
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        store = app.state.tasks
        trip = dict(budget_examples["budget"]["value"]["trip"], destinationId="ru-moscow")
        del trip["destination"]
        task_id = uuid4().hex
        old_body = {
            "taskId": task_id, "trip": trip,
            "targets": {
                "hotels": {"count": 2, "maxTotalRub": None, "excludedObjectIds": ["hotel-boulevard"]},
                "attractions": {"count": 1, "maxTotalRub": None},
            },
        }

        def persist(operation, body, result=None):
            store.connection.execute(
                "INSERT INTO tasks (client_id, task_id, operation, payload, result, created_at) VALUES (?, ?, ?, ?, ?, 0)",
                (admin_id, body["taskId"], operation, json.dumps(body), json.dumps(result) if result else None),
            )

        self.client.portal.call(persist, "recommendations", old_body)
        self.client.portal.call(store.run, admin_id, task_id)
        result = self.client.get("/v1/tasks/" + task_id, headers=key).json()["result"]
        self.assertEqual(set(result["results"]), {"hotels", "attractions"})
        self.assertEqual(result["results"]["hotels"]["items"][0]["objectId"], "hotel-metro")

        saved_id = uuid4().hex
        saved = dict(result, taskId=saved_id)
        saved["results"]["hotels"]["items"][0]["tariff"] = {"name": "Old"}
        self.client.portal.call(persist, "recommendations", dict(old_body, taskId=saved_id), saved)
        item = self.client.get("/v1/tasks/" + saved_id, headers=key).json()["result"]["results"]["hotels"]["items"][0]
        self.assertNotIn("tariff", item)
        diagnostics = self.client.get("/portal/data/preferences/tasks/" + saved_id).json()
        self.assertEqual(diagnostics, {"status": "historical", "stages": []})

        budget_id = uuid4().hex
        budget = budget_examples["budget"]["value"]
        old_budget = dict(budget, taskId=budget_id, selectedHotel=dict(budget["selectedHotel"], tariff={"name": "Old"}))
        self.client.portal.call(persist, "budget", old_budget)
        self.client.portal.call(store.run, admin_id, budget_id)
        result = self.client.get("/v1/tasks/" + budget_id, headers=key).json()["result"]
        self.assertEqual(result["expenses"]["foodTotalRub"], 11200)

    def test_rejection_approval_and_disable(self):
        user, route = self.make_user()
        self.assertEqual(self.post(route, {"action": "reject"}).status_code, 200)
        self.assertEqual(self.login(user).status_code, 403)
        user, route = self.make_user()
        self.assertEqual(self.post(route, {"action": "approve"}).status_code, 200)
        self.assertEqual(self.login(user).status_code, 200)
        key = self.post("keys/api/issue").json()["key"]
        session = self.client.cookies.get("tripflow_portal")
        self.login(self.admin)
        self.assertEqual(self.post(route, {"action": "disable"}).status_code, 200)
        self.client.cookies.clear()
        self.client.cookies.set("tripflow_portal", session)
        self.assertIsNone(self.client.get("/portal/data/session").json()["account"])
        self.assertEqual(self.client.get("/v1/tasks/id", headers={"X-API-Key": key}).status_code, 401)

    def test_pending_and_restart(self):
        admin_id = self.login(self.admin).json()["account"]["id"]
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        body = dict(budget_examples["budget"]["value"], taskId=uuid4().hex)
        store = app.state.tasks
        self.client.portal.call(store.accept, admin_id, "budget", BudgetRequest.model_validate(body))
        path = "/v1/tasks/" + body["taskId"]
        status = self.client.get(path, headers=key)
        self.assertEqual(status.json(), {"taskId": body["taskId"], "status": "pending", "result": None})
        self.assertEqual(status.headers["Retry-After"], "2")
        with TestClient(app) as restarted:
            result = restarted.get(path, headers=key).json()
            self.assertEqual(result["result"]["event"], "budget.finished")
            self.assertEqual(result["result"]["status"], "succeeded")
            self.assertEqual(result["status"], "completed")

    def test_budget_rejects_unverified_rates_and_invalid_plans(self):
        self.login(self.admin)
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        example = budget_examples["budget"]["value"]
        self.hotel_provider.budget_bad_quote = True
        # A bad quote cannot be used when the country has no statistical fallback.
        with patch("src.tripflow_api.budget.national_estimates", return_value=[]):
            accepted = self.client.post("/v1/budget", json=dict(example, taskId=uuid4().hex), headers=key)
            result = self.client.get(accepted.headers["Location"], headers=key).json()["result"]
        self.assertEqual(result["status"], "failed")
        self.assertIsNone(result["expenses"])
        self.assertEqual(result["error"]["code"], "BUDGET_ESTIMATE_FAILED")

        self.hotel_provider.budget_bad_quote = False
        self.hotel_provider.budget_plan = {
            "food": [{"meal": "lunch", "rateId": 2, "firstDay": 1, "lastDay": 4, "unitsPerDay": 1}],
            "transport": [], "otherGroupRub": 0, "assumptions": "Указана ставка другой категории.",
        }
        before = self.hotel_provider.calls.count("/chat/completions")
        accepted = self.client.post("/v1/budget", json=dict(example, taskId=uuid4().hex), headers=key)
        result = self.client.get(accepted.headers["Location"], headers=key).json()["result"]
        self.assertEqual(result["status"], "failed")
        self.assertIsNone(result["expenses"])
        self.assertEqual(self.hotel_provider.calls.count("/chat/completions") - before, 3)

    def test_budget_for_single_day_uses_local_rosstat_rates(self):
        self.login(self.admin)
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        example = budget_examples["budget"]["value"]
        trip = dict(example["trip"], destinationId="ru-moscow", endDate=example["trip"]["startDate"], budgetRub=85001)
        del trip["destination"]
        body = dict(example, trip=trip, selectedHotel=None, taskId=uuid4().hex)
        before = len(self.hotel_provider.calls)
        accepted = self.client.post("/v1/budget", json=body, headers=key)
        result = self.client.get(accepted.headers["Location"], headers=key).json()["result"]
        self.assertEqual(result["status"], "succeeded")
        self.assertGreater(result["expenses"]["foodTotalRub"], 0)
        self.assertEqual(result["expenses"]["reserveTotalRub"], 8501)
        self.assertEqual(self.hotel_provider.calls[before:], ["/chat/completions"])

    def test_budget_counts_breakfast_only_for_the_selected_dated_offer(self):
        self.login(self.admin)
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        hotels = recommendation_examples["hotels"]["value"]
        trip = hotels["trip"]
        stay = f"?checkin={trip['startDate']}&checkout={trip['endDate']}"
        self.hotel_provider.rate_text = "Single room for 1 adult | 8000 RUB per room per night | Breakfast included"
        original_pages = self.hotel_provider.pages
        self.hotel_provider.pages = lambda: [{**row, "url": row["url"] + stay} for row in original_pages()]
        accepted = self.client.post("/v1/recommendations", json=dict(hotels, taskId=uuid4().hex), headers=key)
        result = self.client.get(accepted.headers["Location"], headers=key).json()["result"]
        hotel = result["results"]["hotels"]["items"][0]
        for price, expected in ((hotel["price"], 1052), (hotel["price"] + 1, 4205)):
            body = {"taskId": uuid4().hex, "trip": trip, "selectedAttractions": [],
                    "selectedHotel": {"objectId": hotel["objectId"], "price": price}}
            accepted = self.client.post("/v1/budget", json=body, headers=key)
            estimate_result = self.client.get(accepted.headers["Location"], headers=key).json()["result"]
            self.assertEqual(estimate_result["expenses"]["foodTotalRub"], expected)

    def test_budget_reuses_results_and_rates_separately(self):
        admin_id = self.login(self.admin).json()["account"]["id"]
        key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        example = budget_examples["budget"]["value"]

        def submit(client, headers, body):
            task_id = uuid4().hex
            accepted = client.post("/v1/budget", json=dict(body, taskId=task_id), headers=headers)
            self.assertEqual(accepted.status_code, 202)
            result = client.get(accepted.headers["Location"], headers=headers).json()["result"]
            self.assertEqual((result["taskId"], result["status"]), (task_id, "succeeded"))
            return result

        original = submit(self.client, key, example)
        calls = len(self.hotel_provider.calls)
        self.assertEqual(submit(self.client, key, example)["expenses"], original["expenses"])
        self.assertEqual(len(self.hotel_provider.calls), calls)

        changed = dict(example, trip=dict(example["trip"], budgetRub=50001))
        changed_result = submit(self.client, key, changed)
        self.assertEqual(changed_result["expenses"]["reserveTotalRub"], 5001)
        self.assertEqual(self.hotel_provider.calls[calls:], ["/chat/completions"])

        user, route = self.make_user()
        self.assertEqual(self.post(route, {"action": "approve"}).status_code, 200)
        self.assertEqual(self.login(user).status_code, 200)
        user_key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        calls = len(self.hotel_provider.calls)
        submit(self.client, user_key, example)
        self.assertEqual(self.hotel_provider.calls[calls:], ["/chat/completions"])

        with TestClient(app) as restarted:
            calls = len(self.hotel_provider.calls)
            self.assertEqual(submit(restarted, key, example)["expenses"], original["expenses"])
            self.assertEqual(len(self.hotel_provider.calls), calls)
            restarted.portal.call(app.state.tasks.connection.execute,
                                  "UPDATE budget_result_cache SET expires_at = 0 WHERE client_id = ?", (admin_id,))
            restarted.portal.call(app.state.tasks.connection.execute, "UPDATE budget_rate_cache SET expires_at = 0")
            submit(restarted, key, example)
            self.assertEqual(self.hotel_provider.calls[calls:].count("/v1/tools/search"), 2)

    def test_builder_city_falls_back_to_local_destination(self):
        self.login(self.admin)
        with patch.object(app.state, "geoapify_key", ""):
            response = self.client.get("/portal/data/builder/cities?q=Моск")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["items"][0]["city"], "Москва")

    def test_owner_roles_and_reapplication(self):
        moderator, moderator_route = self.make_user()
        developer, developer_route = self.make_user()
        self.assertEqual(self.post(moderator_route, {"action": "approve"}).status_code, 200)
        self.assertEqual(self.post(moderator_route, {"action": "promote"}).status_code, 200)
        owner_id = self.client.get("/portal/data/session").json()["account"]["id"]

        self.assertEqual(self.login(moderator).json()["account"]["role"], "admin")
        self.assertEqual(self.post(developer_route, {"action": "approve"}).status_code, 200)
        self.assertEqual(self.post(developer_route, {"action": "promote"}).status_code, 403)
        self.assertEqual(self.post(developer_route, {"action": "disable"}).status_code, 403)
        self.assertEqual(self.client.get(f"/portal/data/admin/accounts/{owner_id}/activity").status_code, 404)

        user_key = {"X-API-Key": self.post("keys/api/issue").json()["key"]}
        example = dict(budget_examples["budget"]["value"], taskId=uuid4().hex)
        location = self.client.post("/v1/budget", json=example, headers=user_key).headers["Location"]
        self.assertEqual(self.client.get(location, headers=user_key).status_code, 200)
        self.assertEqual(self.client.post("/v1/budget", content=b"{", headers=user_key).status_code, 422)
        self.assertEqual(self.client.get(location + "-unknown", headers=user_key).status_code, 404)

        self.login(self.admin)
        info = self.client.get("/portal/data/" + moderator_route + "/activity").json()
        self.assertEqual(info["summary"]["total"], 1)
        self.assertEqual(info["usage"]["last24h"], 4)
        self.assertEqual(info["usage"]["submissions"], 2)
        self.assertEqual(info["usage"]["polls"], 2)
        self.assertEqual(info["usage"]["errors"], 2)
        self.assertEqual(self.post(moderator_route, {"action": "disable"}).status_code, 200)
        self.assertEqual(self.client.get(location, headers=user_key).status_code, 401)
        with patch.dict(os.environ, {"TRIPFLOW_PORTAL_ADMIN_EMAIL": "", "TRIPFLOW_PORTAL_ADMIN_PASSWORD": ""}):
            with TestClient(app) as restarted:
                response = restarted.post("/portal/data/login", json=self.admin, headers={"X-Portal-Request": "1"})
                self.assertEqual(response.json()["account"]["role"], "owner")
                headers = {"X-Portal-Request": "1"}
                response = restarted.post("/portal/data/register", json=dict(moderator, password="wrong-password"), headers=headers)
                self.assertEqual(response.status_code, 409)
                self.assertEqual(restarted.post("/portal/data/register", json=moderator, headers=headers).status_code, 200)
                accounts = restarted.get("/portal/data/admin/accounts").json()["accounts"]
                row = next(row for row in accounts if row["email"] == moderator["email"])
                self.assertEqual((row["role"], row["status"], row["ownerReview"]), ("developer", "pending", True))
                response = restarted.post("/portal/data/login", json=developer, headers=headers)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(restarted.get("/portal/data/admin/accounts").status_code, 403)
                restarted.post("/portal/data/login", json=self.admin, headers=headers)
                restarted.post("/portal/data/" + developer_route, json={"action": "promote"}, headers=headers)
                restarted.post("/portal/data/login", json=developer, headers=headers)
                response = restarted.post("/portal/data/" + moderator_route, json={"action": "approve"}, headers=headers)
                self.assertEqual(response.status_code, 403)
                restarted.post("/portal/data/login", json=self.admin, headers=headers)
                response = restarted.post("/portal/data/" + moderator_route, json={"action": "approve"}, headers=headers)
                self.assertEqual(response.status_code, 200)
                response = restarted.post("/portal/data/login", json=moderator, headers=headers)
                self.assertEqual(response.json()["account"]["role"], "developer")
                self.assertIsNone(response.json()["account"]["keys"]["api"]["hint"])
