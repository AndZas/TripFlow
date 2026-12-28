import json
import os
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx

from hotel_fixtures import ATTRACTIONS
from src.tripflow_api.attraction_cache import attraction_fingerprint
from src.tripflow_api.attraction_web import admission_price, photo_url, web_candidate
from src.tripflow_api.attractions import discover, excluded_place_categories, wikidata_images
from src.tripflow_api.budget_rates import numbeo_rates
from src.tripflow_api.database import Database
from src.tripflow_api.hotel_evidence import Exchange, Rate, checked_rate, quoted_amounts, unit_problem
from src.tripflow_api.hotel_catalog import same_listing_name
from src.tripflow_api.hotel_market import references
from src.tripflow_api.hotel_sources import HotelSources
from src.tripflow_api.hotel_tools import fetch_global_fx
from src.tripflow_api.preference_model import parse_conditions
from src.tripflow_api.schemas import Destination, RecommendationsRequest
from src.tripflow_api.tasks import TaskStore


PARIS = Destination(city="Paris", countryCode="FR", latitude=48.8566, longitude=2.3522)
KYOTO = Destination(city="Kyoto", countryCode="JP", latitude=35.01, longitude=135.77)


def request(destination=PARIS, **changes):
    return RecommendationsRequest.model_validate({
        "taskId": "task", "targets": "attractions", "count": 2, "maxTotalRub": 1000,
        "refinement": None, "excludedObjectIds": [],
        "trip": {"destination": destination.model_dump(), "startDate": "2027-05-01", "endDate": "2027-05-04",
                 "travelers": 2, "budgetRub": 100000, "preferences": None}, **changes,
    })


def exchange():
    return Exchange(AsyncMock(return_value={"date": "23.12.2026", "rates": {"EUR": ["1", "100"], "AED": ["1", "25"]}}))


class SearchOptimizationTests(unittest.IsolatedAsyncioTestCase):
    async def test_unrealistic_hotel_ceiling_skips_all_external_calls(self):
        body = request(targets="hotels", maxTotalRub=50)
        body = body.model_copy(update={"trip": body.trip.model_copy(update={"preferences": "С детьми, нужен завтрак"})})
        calls = []

        def unexpected(req):
            calls.append(req.url.path)
            return httpx.Response(503)

        with patch.dict(os.environ, {"DATABASE_URL": "", "GEOAPIFY_API_KEY": "key", "HOTEL_ENRICHMENT": "off"}):
            db = Database(Path(":memory:"))
            try:
                async with httpx.AsyncClient(transport=httpx.MockTransport(unexpected)) as client:
                    store = TaskStore(db, client, True, client, {})
                    store.accept("account", "recommendations", body)
                    await store.run("account", body.taskId)
                    batch = store.status("account", body.taskId)["result"]["results"]["hotels"]
                    self.assertEqual(batch["error"]["code"], "HOTEL_BUDGET_TOO_LOW")
                    self.assertEqual(batch["items"], [])
                    self.assertEqual(calls, [])
            finally:
                db.close()

    async def test_unknown_attraction_price_is_allowed_with_positive_ceiling(self):
        transport = httpx.MockTransport(lambda req: httpx.Response(200, json={"features": ATTRACTIONS}))
        async with httpx.AsyncClient(transport=transport) as client:
            full, _, error = await discover(client, "key", KYOTO, request(KYOTO))
            free, _, _ = await discover(client, "key", KYOTO, request(KYOTO, maxTotalRub=0))
        self.assertIsNone(error)
        self.assertCountEqual([item["name"] for item in full], ["Kyoto Museum", "Kyoto Park"])
        self.assertEqual([item["name"] for item in free], ["Kyoto Park"])

    async def test_generic_place_category_exclusion_applies_before_map_selection(self):
        excluded = excluded_place_categories([{"role": "excluded", "meaning": "Не предлагать музеи"}])
        specific = excluded_place_categories([{"role": "excluded", "meaning": "Не предлагать музей Прадо"}])
        self.assertEqual(excluded, {"Музей"})
        self.assertEqual(specific, set())
        transport = httpx.MockTransport(lambda req: httpx.Response(200, json={"features": ATTRACTIONS}))
        async with httpx.AsyncClient(transport=transport) as client:
            items, _, _ = await discover(client, "key", KYOTO, request(KYOTO), banned_categories=excluded)
        self.assertEqual([item["name"] for item in items], ["Kyoto Park"])

    async def test_foreign_admission_requires_a_complete_supported_price(self):
        url = "https://museum.example.test/tickets"
        fx = exchange()
        ticket = "Adult admission: €12.50"
        price = await admission_price(ticket, ticket, url, "FR", fx)
        self.assertEqual((price["amountRub"], price["basis"]), (1250, "person_admission"))
        markdown = await admission_price("Adults: €12.50", "- **Adults: €12.50**", url, "FR", fx)
        self.assertEqual(markdown["amountRub"], 1250)
        for line in ("Adult admission: €10–€20", "Adult admission: €10 on Sundays", "Adult admission: €10 / child €5"):
            self.assertIsNone(await admission_price(line, line, url, "FR", fx))
        free = await admission_price("Entrée gratuite", "Entrée gratuite", url, "FR", fx)
        self.assertEqual(free["amountRub"], 0)

    async def test_missing_model_price_can_use_literal_ticket_line_on_place_page(self):
        page = {"url": "https://museum.example.test/tickets", "title": "Kyoto Museum", "text": "Kyoto, Japan\nAdult admission: 500 RUB"}
        raw = {"source": 1, "name": "Kyoto Museum", "location": "Kyoto, Japan", "category": "Музей"}
        item = await web_candidate(raw, [page], KYOTO, [], None)
        self.assertEqual(item["price"]["amountRub"], 500)

    async def test_commons_image_uses_file_url_and_skips_deprecated_statement(self):
        expected = "https://commons.wikimedia.org/wiki/Special:FilePath/Temple%20photo.jpg"
        self.assertEqual(photo_url("https://commons.wikimedia.org/wiki/File:Temple_photo.jpg"),
                         "https://commons.wikimedia.org/wiki/Special:FilePath/Temple_photo.jpg")
        transport = httpx.MockTransport(lambda request: httpx.Response(200, json={"entities": {"Q12": {"claims": {"P18": [
            {"rank": "deprecated", "mainsnak": {"datavalue": {"value": "Old.png"}}},
            {"rank": "normal", "mainsnak": {"datavalue": {"value": "Temple photo.jpg"}}},
        ]}}}}))
        async with httpx.AsyncClient(transport=transport) as client:
            self.assertEqual(await wikidata_images(client, {"Q12"}), {"Q12": expected})

    async def test_city_cost_table_selects_the_correct_city_and_column(self):
        row = {"url": "https://www.numbeo.com/cost-of-living/compare_cities.jsp?city1=Paris&city2=Paris&country1=France&country2=France",
               "title": "Cost of Living Comparison Between Paris and Paris",
               "content": "Meal at an Inexpensive Restaurant | €17.00 | €17.00 | 0.0 %\n"
                          "One-Way Ticket (Local Transport) | €2.55 | €2.55 | 0.0 %"}
        rates = await numbeo_rates([row], PARIS, exchange(), {"food", "transport"})
        self.assertEqual({rate["category"]: rate["rub"] for rate in rates}, {"food": "1700.00", "transport": "255.00"})
        comparison = {**row, "url": row["url"].replace("city1=Paris", "city1=Lyon"),
                      "content": "Meal at an Inexpensive Restaurant | €11.00 | €17.00 | 54.5 %"}
        result = await numbeo_rates([comparison], PARIS, exchange(), {"food"})
        self.assertEqual(result[0]["rub"], "1700.00")
        self.assertEqual(await numbeo_rates([{**comparison, "url": comparison["url"].replace("city2=Paris", "city2=Nice")}],
                                           PARIS, exchange(), {"food"}), [])

    async def test_currency_fallback_uses_recent_global_rate_only_for_missing_currency(self):
        today = date.today().isoformat()
        transport = httpx.MockTransport(lambda req: httpx.Response(200, json=[
            {"base": "RUB", "quote": "ARS", "rate": 20, "date": today},
            {"base": "RUB", "quote": "EUR", "rate": 0.02, "date": today},
            {"base": "RUB", "quote": "VND", "rate": 300, "date": "2020-01-01"},
        ]))
        async with httpx.AsyncClient(transport=transport) as client:
            primary = AsyncMock(return_value={"date": "23.12.2026", "rates": {"EUR": ["1", "100"]}})
            async def load():
                return await fetch_global_fx(client)
            fallback = AsyncMock(side_effect=load)
            fx = Exchange(primary, fallback)
            self.assertEqual((await fx.quote("EUR", refresh=True))["valueRub"], "100")
            fallback.assert_not_awaited()
            self.assertEqual((await fx.quote("ARS", refresh=True))["valueRub"], "0.05")
            self.assertIsNone(await fx.quote("VND", refresh=True))
            fallback.assert_awaited_once()

    def test_listing_price_requires_city_country_and_named_hotel_section(self):
        row = {"url": "https://ae.trip.com/hotels/star3/city/fr/paris.html", "title": "Hotels in Paris",
               "content": "## Verified Reviews From Guests at Paris Hotels\n### Hôtel Lebron\nReview\nPrice per night from:AED 305\n"
                          "## Frequently Asked Questions\n### Something else\nPrice per night from:AED 10"}
        rates = references([row], PARIS)
        self.assertEqual([(rate["name"], rate["amount"], rate["currency"]) for rate in rates], [("Hôtel Lebron", "305", "AED")])
        self.assertEqual(references([{**row, "url": row["url"].replace("/fr/", "/us/")}], PARIS), [])
        statistics = {**row, "content": "For 3 star hotels in Paris, the average price on weekdays is AED 300, "
                                         "the average price on weekends (Friday–Saturday) is AED 350."}
        rates = references([statistics], PARIS)
        self.assertEqual([(rate["stars"], rate["amount"]) for rate in rates], [(3, "350")])
        nyc = Destination(city="New York", countryCode="US", latitude=40.7128, longitude=-74.0060)
        city_cost = {"url": "https://www.budgetyourtrip.com/united-states-of-america/new-york-city/trip-cost-5128581",
                     "title": "How much does a trip to New York City Cost?",
                     "content": "Based on available hotels in the New York City, the average price for a hotel room is $225 per night."}
        rates = references([city_cost], nyc)
        self.assertEqual([(rate["stars"], rate["amount"], rate["currency"]) for rate in rates], [(None, "225", "USD")])

    def test_coupon_amount_is_not_a_nightly_room_price(self):
        url = "https://www.trip.com/hotels/detail/?hotelId=51068102&checkIn=2026-06-26&checkOut=2026-06-27&crn=1&curr=USD"
        line = "Up to US$12 off"
        rate = Rate(source=1, quote=line, amount="12", currency="USD", basis="room_night", kind="published",
                    start="2026-06-26", end="2026-06-27")
        self.assertIsNone(checked_rate(rate, {"sourceUrl": url, "quote": line}, "FR",
                                       offer="Single room\n" + line, context="Single room\n" + line))
        self.assertEqual(unit_problem("room_night", 1, "Single room\n" + line, "US$12", overnight=True), "unverified_unit")

    async def test_listing_geocode_does_not_accept_similarly_named_place(self):
        sources = HotelSources(None, "key")
        common = {"result_type": "amenity", "category": "accommodation.hotel", "country_code": "fr", "city": "Paris",
                  "lat": 48.8766, "lon": 2.3439, "rank": {"confidence": 0.5}, "formatted": "4 Rue Lamartine, Paris, France"}
        sources.request = AsyncMock(return_value=[{**common, "name": "Grand Hôtel", "place_id": "other"},
                                                   {**common, "name": "Lebron", "place_id": "good"}])
        hotel = await sources.verify_listing("Hôtel Lebron", PARIS, "")
        self.assertEqual(hotel["providerIds"], {"geoapify": "good"})

    async def test_citywide_listing_verification_accepts_city_borough(self):
        new_york = Destination(city="New York", countryCode="US", latitude=40.7128, longitude=-74.0060)
        sources = HotelSources(None, "key")
        row = {"name": "Queens Hotel", "result_type": "amenity", "category": "accommodation.hotel", "country_code": "us",
               "city": "Queens", "lat": 40.65, "lon": -73.82, "rank": {"confidence": 0.9}, "place_id": "queens",
               "formatted": "Queens, New York, USA"}
        sources.request = AsyncMock(return_value=[row])
        self.assertIsNotNone(await sources.verify_listing("Queens Hotel", new_york, ""))
        sources.request = AsyncMock(return_value=[{**row, "city": "Jersey City"}])
        self.assertIsNone(await sources.verify_listing("Queens Hotel", new_york, ""))

    def test_argentine_peso_table_symbol_is_unambiguous(self):
        amounts = quoted_amounts("ARS", "Meal at an Inexpensive Restaurant | Arg$28,597.57", "AR")
        self.assertEqual(str(amounts[0][0]), "28597.57")

    def test_listing_name_can_match_local_spelling_without_merging_branches(self):
        self.assertTrue(same_listing_name({"name": "Ilkay Hotel"}, {"name": "İlkay Hotel Istanbul"}, ["Istanbul"]))
        self.assertFalse(same_listing_name({"name": "Havana Hotel Suites Taksim"},
                                          {"name": "Havana Hotel Suites Sultanahmet"}, ["Istanbul"]))

    def test_attraction_cache_ignores_dates_but_keeps_group_size(self):
        original = request()
        changed_dates = original.model_copy(update={"trip": original.trip.model_copy(update={"endDate": original.trip.startDate})})
        changed_group = original.model_copy(update={"trip": original.trip.model_copy(update={"travelers": 4})})

        def key(body):
            return attraction_fingerprint(body, PARIS, set(), [], deepseek=True, geoapify=True)

        self.assertEqual(key(original), key(changed_dates))
        self.assertNotEqual(key(original), key(changed_group))

    def test_visit_category_exclusion_does_not_require_a_hotel_amenity_proof(self):
        excluded = {"role": "excluded", "meaning": "Не предлагать ночные клубы", "quote": "без ночных клубов", "ambiguous": False}
        conditions = [{**excluded, "scope": scope} for scope in ("hotels", "attractions")]
        result = parse_conditions(json.dumps({"conditions": conditions}), {"preferences": "С детьми, без ночных клубов"})
        self.assertEqual([item["scope"] for item in result["conditions"]], ["attractions"])
