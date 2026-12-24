"""Published city-level nightly room statistics used when a property has no rate."""

import re
from statistics import median
from urllib.parse import unquote, urlsplit

from babel import Locale

from .hotel_evidence import (CURRENCY_MARK, PRICE_NUMBER, SHARED_BED, city_aliases, country_names, name_matches,
                             normalized, quoted_amounts, source_url, written_currencies)


PRICE = rf"(?:{CURRENCY_MARK})\s*{PRICE_NUMBER}|{PRICE_NUMBER}\s*(?:{CURRENCY_MARK})"
TRIP_RATE = re.compile(
    rf"average (?:price|cost) (?:for|of) a ([1-5])-star hotel in (.+?) "
    rf"(?:this weekend |during weekdays |on weekdays )?is\s+({PRICE})\s+per night", re.I,
)
TRIP_WEEKLY = re.compile(rf"for ([1-5])[- ]star hotels in (.+?), the average price on weekdays is\s+({PRICE}),\s*"
                         rf"(?:and\s+)?the average price on weekends(?:\s*\([^)]*\))? is\s+({PRICE})", re.I)
BUDGET_RATE = re.compile(rf"average hotel price in (.+?) is (?:a very reasonable |around |about )?({PRICE})", re.I)
BUDGET_ROOM_RATE = re.compile(rf"average price for a hotel room is\s+({PRICE})\s+per night", re.I)
COMBINED_RATE = re.compile(rf"average price (?:of|for) a hotel in (.+?) (?:has been around|is around|is)\s+({PRICE})\s*/\s*night", re.I)
COMBINED_STARS = re.compile(rf"(?:a\s+)?([1-5])-star(?: hotel(?: in .+?)?)? (?:to be around |at )?({PRICE})\s*/\s*night", re.I)
TRIP_LIST_PRICE = re.compile(rf"^Price per night from\s*:?\s*({PRICE})\s*$", re.I)
TRIP_ONE_NIGHT = re.compile(r"^1 night\s+From (US\$|€|£)(\d+(?:\.\d{1,2})?)\s*$", re.M)
LISTING_RESTRICTED = re.compile(r"capsule|hostel|auberge de jeunesse|dormitory|women.only|men.only|male.only|"
                                r"カプセル|капсул|хостел", re.I)


def referenced_price(amount, country, default_currency=None):
    # A bare dollar sign is accepted only from a site whose currency is explicit.
    if amount.lstrip().startswith("$") and not default_currency:
        return None
    currency = default_currency if amount.lstrip().startswith("$") else None
    if currency:
        value = quoted_amounts(currency, amount, "US" if currency == "USD" else country)
    else:
        currencies = written_currencies(amount, country)
        if len(currencies) != 1:
            return None
        currency = next(iter(currencies))
        value = quoted_amounts(currency, amount, country)
    if len(value) != 1 or value[0][0] is None or value[0][0] <= 0:
        return None
    return currency, value[0][0]


def references(rows, destination, aliases=()):
    city_names = {normalized(name) for name in city_aliases(destination, aliases)}
    country = normalized(Locale("en").territories.get(destination.countryCode, destination.countryCode))
    found = []
    for row in rows:
        url = source_url(row["url"])
        if not url:
            continue
        parts = urlsplit(url)
        host, path = parts.hostname, unquote(parts.path)
        trip = (host == "trip.com" or host.endswith(".trip.com")) and re.fullmatch(r"/hotels/(?:[^/]+/)?city/([a-z]{2})/([^/]+)\.html", path, re.I)
        budget = host in ("budgetyourtrip.com", "www.budgetyourtrip.com") and (
            re.fullmatch(r"/hotels/([^/]+)/(.+)-\d+", path) or
            re.fullmatch(r"/([^/]+)/([^/]+)/(?:trip-cost|expensive)-\d+", path)
        )
        if trip and trip[1].upper() == destination.countryCode and normalized(trip[2]) in city_names:
            dollar = "USD" if host == "us.trip.com" else None
            # Aggregate one-night listings only on a city AND country scoped
            # hotel page. These are never quoted as a specific hotel's offer.
            tier = re.search(r"/star([1-5])/city/", path)
            if tier and any(name_matches(name, row.get("title", "")) for name in city_names):
                samples = {}
                for match in TRIP_ONE_NIGHT.finditer(row["content"]):
                    context = row["content"][max(0, match.start()-280):match.start()]
                    if LISTING_RESTRICTED.search(context) or SHARED_BED.search(context):
                        continue
                    value = float(match[2])
                    if 0 < value <= 1_000_000:
                        samples.setdefault(match[1], []).append(value)
                for mark, amounts in samples.items():
                    if len(amounts) >= 3:
                        found.append({"stars": int(tier[1]), "currency": {"US$":"USD", "€":"EUR", "£":"GBP"}[mark],
                                      "amount": str(median(amounts)), "sourceUrl": url,
                                      "quote": "1 night / From", "sample": amounts, "method": "median"})
            for match in TRIP_RATE.finditer(row["content"]):
                if normalized(match[2]) not in city_names:
                    continue
                if price := referenced_price(match[3], destination.countryCode, dollar):
                    found.append({"stars": int(match[1]), "currency": price[0], "amount": str(price[1]),
                                  "sourceUrl": url, "quote": match[0]})
            for match in TRIP_WEEKLY.finditer(row["content"]):
                if normalized(match[2]) not in city_names:
                    continue
                weekdays = referenced_price(match[3], destination.countryCode, dollar)
                weekends = referenced_price(match[4], destination.countryCode, dollar)
                if weekdays and weekends and weekdays[0] == weekends[0]:
                    found.append({"stars": int(match[1]), "currency": weekdays[0], "amount": str(max(weekdays[1], weekends[1])),
                                  "sourceUrl": url, "quote": match[0]})
            # Only consume named rows in the site's verified hotel review section.
            review_section = False
            name = None
            shared = False
            for line in row["content"].splitlines():
                if line.startswith("## "):
                    review_section = bool(re.search(r"verified reviews from guests at .+ hotels|latest reviews for .+ hotels", line, re.I))
                    name = None
                elif review_section and line.startswith("### "):
                    name = line[4:].strip()
                    shared = bool(LISTING_RESTRICTED.search(name))
                elif review_section and name and SHARED_BED.search(line):
                    shared = True
                elif review_section and name and (match := TRIP_LIST_PRICE.fullmatch(line.strip())):
                    if not shared and (price := referenced_price(match[1], destination.countryCode, dollar)):
                        found.append({"name": name, "stars": None, "currency": price[0], "amount": str(price[1]),
                                      "sourceUrl": url, "quote": line.strip()})
                    name = None
        elif budget and normalized(budget[2]) in city_names and (
            normalized(budget[1]) == country or country_names()[0].get(normalized(budget[1])) == destination.countryCode
            or destination.countryCode == "US" and normalized(budget[1]) == "united states of america"
        ):
            text = row["content"]
            # The city's accommodation statistics must explicitly be for a single night.
            default_currency = "USD" if destination.countryCode == "US" or re.search(r"\bUSD\b|U\.S\. Dollars|US Dollars", text, re.I) else None
            if re.search(r"hotel price for 1 night|nightly room prices", text, re.I):
                for match in BUDGET_RATE.finditer(text):
                    if normalized(match[1]) not in city_names:
                        continue
                    if price := referenced_price(match[2], destination.countryCode, default_currency):
                        found.append({"stars": None, "currency": price[0], "amount": str(price[1]),
                                      "sourceUrl": url, "quote": match[0]})
            for match in BUDGET_ROOM_RATE.finditer(text):
                if price := referenced_price(match[1], destination.countryCode, default_currency):
                    found.append({"stars": None, "currency": price[0], "amount": str(price[1]),
                                  "sourceUrl": url, "quote": match[0]})
        elif re.fullmatch(r"(?:www\.)?hotelscombined\.(?:com|com\.au|com\.sg|com\.tw|co\.uk|ca|ie|co\.nz)", host):
            market = re.fullmatch(r"/Place/(.+?)(?:-[1-5]-Star-Hotels\.[^.]+\.\d+\.ksp|\.htm)", path, re.I)
            city_evidence = [row["title"], *row["content"][:6500].splitlines()]
            countries = country_names()[0]
            if not market or normalized(market[1]) not in city_names or not any(
                any(name_matches(name, line) for name in city_names) and
                any(countries.get(normalized(part)) == destination.countryCode for part in re.split(r"[,;|]", line))
                for line in city_evidence if len(line) <= 300
            ):
                continue
            for line in row["content"].splitlines():
                # The country-qualified site determines the currency of a bare $.
                tonight = re.search(r"hotels in (.+?) tonight starting .*?average cost of "
                                    r"(S\$|NZ\$|A\$|C\$|\$|€|£)\s*(\d{1,6})(?:, based on| based on)", line, re.I)
                if tonight and normalized(tonight[1]) in city_names and int(tonight[3]) > 0:
                    currency = {"S$":"SGD", "NZ$":"NZD", "A$":"AUD", "C$":"CAD", "€":"EUR", "£":"GBP"}.get(tonight[2])
                    if tonight[2] == "$":
                        currency = {"co.nz":"NZD", "com.au":"AUD", "ca":"CAD", "com":"USD"}.get(
                            host.split("hotelscombined.")[-1])
                    if currency:
                        found.append({"stars": None, "currency": currency, "amount": tonight[3],
                                      "sourceUrl": url, "quote": line.strip()})
                for match in COMBINED_RATE.finditer(line):
                    if normalized(match[1]) in city_names and (price := referenced_price(match[2], destination.countryCode)):
                        found.append({"stars": None, "currency": price[0], "amount": str(price[1]),
                                      "sourceUrl": url, "quote": match[0]})
                if "year-round prices" in line.casefold() and any(name_matches(name, line) for name in city_names):
                    for match in COMBINED_STARS.finditer(line):
                        if price := referenced_price(match[2], destination.countryCode):
                            found.append({"stars": int(match[1]), "currency": price[0], "amount": str(price[1]),
                                          "sourceUrl": url, "quote": line.strip()})
    return found
