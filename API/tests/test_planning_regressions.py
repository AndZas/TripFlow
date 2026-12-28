import json
import os
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

from src.tripflow_api.attractions import page_images
from src.tripflow_api.budget import BudgetPlan, complete_meals, estimate, normalize_transport, total_for
from src.tripflow_api.budget_cache import budget_fingerprint
from src.tripflow_api.budget_rates import national_estimates, rosstat_rates
from src.tripflow_api.database import Database
from src.tripflow_api.hotel_enrichment import collect_fields, parse_page
from src.tripflow_api.hotel_evidence import heading_stars
from src.tripflow_api.hotel_market import references
from src.tripflow_api.hotel_sources import city_matches
from src.tripflow_api.hotel_tools import JOB_SECONDS
from src.tripflow_api.schemas import BudgetRequest, Destination
from src.tripflow_api.tasks import TaskStore
from hotel_fixtures import HotelProvider


MOSCOW = Destination(city="Москва", countryCode="RU", latitude=55.7558, longitude=37.6173)
TRIP = dict(destination=MOSCOW.model_dump(), startDate="2027-05-10", endDate="2027-05-13",
            travelers=2, budgetRub=96001, preferences=None)


def plan():
    return BudgetPlan.model_validate({
        "food": [dict(meal=meal, rateId=1, firstDay=1, lastDay=4, unitsPerDay=1)
                 for meal in ("lunch", "dinner")],
        "transport": [dict(rateId=2, firstDay=1, lastDay=4, unitsPerDay=4)],
        "otherGroupRub": 0, "assumptions": "Обед и ужин, две поездки на человека.",
    })


class PlanningRegressions(unittest.IsolatedAsyncioTestCase):
    def test_region_match_and_observed_rates(self):
        for city, prefix, region in [("Торжок", "городской округ", "Тверская область"),
                                     ("Суздаль", "городское поселение", "Владимирская область")]:
            destination = MOSCOW.model_copy(update={"city": city})
            self.assertTrue(city_matches(prefix + " " + city, destination))
            self.assertFalse(city_matches(prefix + " " + city + " Северный", destination))
            rates = rosstat_rates(destination, region)
            self.assertEqual({r["category"] for r in rates}, {"food", "transport"})
            self.assertTrue(all(r["scope"] == "region" for r in rates))

    def test_fallback_only_fills_missing_categories_with_provenance(self):
        target = Destination(city="Pori", countryCode="FI", latitude=61.48, longitude=21.8)
        rates = national_estimates(target, {"transport"})
        self.assertEqual({r["category"] for r in rates}, {"transport"})
        self.assertEqual({r["scope"] for r in rates}, {"country_estimate"})
        self.assertTrue(all(float(r["rub"]) > float(r["baseRub"]) and r["levelSources"] for r in rates))
        self.assertEqual(national_estimates(target.model_copy(update={"countryCode": "XX"}), {"food"}), [])

    def test_meal_inclusion_is_applied_once_on_days_after_arrival(self):
        data = plan()
        rates = [dict(category="food", unit="meal", rub="100")]
        self.assertEqual(complete_meals(data, "Нужен отель с завтраком"), 4)
        self.assertEqual(complete_meals(data, None), 0)
        self.assertEqual(total_for(data.food, rates, "food", 4, 2, None), 2400)
        self.assertEqual(total_for(data.food, rates, "food", 4, 2, {"quote": "included"}), 1800)
        self.assertEqual(complete_meals(plan(), "Не завтракаем"), 0)

    def test_transport_uses_person_rides_and_group_kilometers(self):
        rates = [{}, dict(category="transport", unit="ride", rub="50")]
        data = plan()
        normalize_transport(data, rates, "Ездим на метро")
        self.assertEqual(total_for(data.transport, rates, "transport", 4, 2, None), 800)
        normalize_transport(data, rates, "3 поездки в день на человека")
        self.assertEqual(total_for(data.transport, rates, "transport", 4, 2, None), 1200)
        rates[1]["unit"] = "vehicle_km"
        normalize_transport(data, rates, "Только такси")
        self.assertEqual(total_for(data.transport, rates, "transport", 4, 2, None), 600)
        normalize_transport(data, rates, "Только пешком")
        self.assertEqual(data.transport, [])

    async def test_admission_is_never_passed_to_expense_model(self):
        body = dict(taskId="b", trip=TRIP, selectedHotel=None, selectedAttractions=[])
        original = BudgetRequest.model_validate(body)
        selected = BudgetRequest.model_validate(dict(body, selectedAttractions=[
            dict(objectId="unknown", price=None),
            dict(objectId="paid", price=dict(amountRub=675, basis="person_admission", kind="source"))]))
        key = budget_fingerprint(original, MOSCOW, None, None)
        self.assertEqual(budget_fingerprint(selected, MOSCOW, None, None), key)
        self.assertNotEqual(budget_fingerprint(selected, MOSCOW, None, {"quote": "included"}), key)
        seen = []

        def capture(req):
            seen.append(json.loads(json.loads(req.content)["messages"][1]["content"]))
            return HotelProvider()(req)

        async with httpx.AsyncClient(base_url="https://test.example", transport=httpx.MockTransport(capture)) as client:
            expenses, _ = await estimate(selected, MOSCOW, None, client, None, None, None)
        self.assertNotIn("selectedAttractions", seen[0])
        self.assertNotIn("selectedHotel", seen[0])
        self.assertEqual(expenses["otherExpensesTotalRub"], 321)
        self.assertEqual(expenses["reserveTotalRub"], 9601)

    def test_city_median_is_scoped_and_excludes_dorms(self):
        city = Destination(city="Pori", countryCode="FI", latitude=61.48, longitude=21.8)
        blocks = ["Hotels in Pori\n1 night\nFrom US$" + str(n) for n in (80, 90, 150)]
        row = dict(url="https://www.trip.com/hotels/star3/city/fi/pori.html",
                   title="Pori hotels", content="\n".join(blocks + ["Hostel dormitory\n1 night\nFrom US$1"]))
        self.assertEqual(float(references([row], city)[0]["amount"]), 90)
        self.assertEqual(references([{**row, "url": row["url"].replace("/fi/", "/fr/")}], city), [])
        self.assertEqual(references([{**row, "content": "\n".join(blocks[:2])}], city), [])

    def test_stars_in_property_title_are_not_review_scores(self):
        name = "Отель Marins Новосибирск"
        self.assertEqual(heading_stars(name, name + " 4* в Новосибирске 2 119 отзывов"), 4)
        for title in [name + " 4.5 / 5", name + " 4**", "Отели 5* " + name, name + " и другой отель 3*"]:
            self.assertIsNone(heading_stars(name, title))

    def test_gallery_matches_house_number_and_uses_same_host(self):
        hotel = dict(name="Отель Северный", address="Москва, Дурасовский пер., д. 7")
        filename = "0123456789abcdef.jpg"
        html = (f'<title>Отель Северный, Москва</title>переулок Дурасовский, дом 7'
                f'<img src="/small/{filename}" alt="Фасад">'
                f'<img src="https://other.example/900x600/{filename}">'
                f'<img src="/800x600/{filename}">')
        url = "https://hotel.example/rooms"
        fields = collect_fields(parse_page(html, url), hotel, MOSCOW)
        self.assertEqual(fields["image"]["value"], "https://hotel.example/800x600/" + filename)
        wrong = parse_page(html.replace("дом 7", "дом 71"), url)
        self.assertNotIn("image", collect_fields(wrong, hotel, MOSCOW))

    async def test_article_image_requires_matching_title_and_location(self):
        def reply(req):
            return httpx.Response(200, json={"query": {"pages": {
                str(i): {"title": name, "coordinates": [{"lat": lat, "lon": 37.62}],
                         "thumbnail": {"source": "https://upload.wikimedia.org/picture.jpg"}}
                for i, (name, lat) in enumerate([("Парк", 55.755), ("Музей", 48)])}}})
        items = [dict(name=name, imageUrl=None) for name in ("Парк", "Музей")]
        async with httpx.AsyncClient(transport=httpx.MockTransport(reply)) as client:
            await page_images(client, items, MOSCOW)
        self.assertIsNotNone(items[0]["imageUrl"])
        self.assertIsNone(items[1]["imageUrl"])

    async def test_translations_share_one_slot_and_reserve_moves_up(self):
        names = ["Fushimi Inari Taisha", "伏見稲荷大社", "西本願寺"]
        calls = []

        def reply(req):
            calls.append(req.url.host)
            return httpx.Response(200, json={"query": {"pages": {
                str(i): {"title": name, "coordinates": [{"lat": 35, "lon": 135.77}],
                         "pageprops": {"wikibase_item": "Q1" if i < 2 else "Q2"}}
                for i, name in enumerate(names) if name in req.url.params["titles"]}}})

        items = [dict(name=name, imageUrl=None) for name in names]
        city = Destination(city="Киото", countryCode="JP", latitude=35.01, longitude=135.77)
        async with httpx.AsyncClient(transport=httpx.MockTransport(reply)) as client:
            places = await page_images(client, items, city, 2)
        self.assertEqual(places, [items[0], items[2]])
        self.assertEqual(len(calls), 2)

    async def test_profile_b_repeat_and_exclusions(self):
        from src.tripflow_api.schemas import RecommendationsRequest
        provider = HotelProvider()
        destination = dict(city="Kyoto", countryCode="JP", latitude=35.01, longitude=135.77)
        with patch.dict(os.environ, {"DATABASE_URL": "", "HOTEL_SEARCH_PROFILE": "B",
                                    "HOTEL_ENRICHMENT": "off", "GEOAPIFY_API_KEY": ""}):
            db = Database(Path(":memory:"))
            self.addCleanup(db.close)
            async with httpx.AsyncClient(transport=httpx.MockTransport(provider),
                                         base_url="https://test.example") as client:
                store = TaskStore(db, client, True, client, {})

                async def submit(task_id, excluded):
                    body = RecommendationsRequest.model_validate(dict(
                        taskId=task_id, trip=dict(TRIP, destination=destination), targets="hotels",
                        count=4, maxTotalRub=90000, refinement=None, excludedObjectIds=excluded))
                    store.accept("one", "recommendations", body)
                    await store.run("one", task_id)
                    return store.status("one", task_id)["result"]["results"]["hotels"]

                first = await submit("first", [])
                self.assertTrue(0 < len(first["items"]) < 4)
                calls = len(provider.calls)
                self.assertEqual(first, await submit("again", []))
                self.assertEqual(len(provider.calls), calls)
                self.assertEqual(store.hotels.details(("one", "again"))["reusedFromTaskId"], "first")
                excluded = first["items"][0]["objectId"]
                changed = await submit("more", [excluded])
                self.assertNotIn(excluded, [r["objectId"] for r in changed["items"]])
                self.assertLessEqual(JOB_SECONDS, 60)
