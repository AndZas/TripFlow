<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [City map](#city-map) · [City list](destinations.json) · [Rates](#trace-a-rate-back-to-a-spreadsheet)

<a href="../README.md"><img width="100%" src="../docs/art/headers/cities.svg" alt="TripFlow · Shared data"></a>

**Four starter cities and the source of TripFlow’s daily rates.**

</div>

## City map

The [starter catalog](destinations.json) suggests these four cities without a Geoapify key. Select a pin to see the city ID and a place with free admission in the demo.

```geojson
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": {"City": "Saint Petersburg", "ID": "ru-saint-petersburg", "Free admission": "Field of Mars", "marker-color": "#2755a2"},
      "geometry": { "type": "Point", "coordinates": [30.31413, 59.93863] }
    },
    {
      "type": "Feature",
      "properties": {"City": "Moscow", "ID": "ru-moscow", "Free admission": "Muzeon Park", "marker-color": "#116453"},
      "geometry": { "type": "Point", "coordinates": [37.61781, 55.75204] }
    },
    {
      "type": "Feature",
      "properties": {"City": "Nizhny Novgorod", "ID": "ru-nizhny-novgorod", "Free admission": "Switzerland Park", "marker-color": "#b04e25"},
      "geometry": { "type": "Point", "coordinates": [44.00205, 56.32867] }
    },
    {
      "type": "Feature",
      "properties": {"City": "Kazan", "ID": "ru-kazan", "Free admission": "Black Lake Park", "marker-color": "#684ba2"},
      "geometry": { "type": "Point", "coordinates": [49.12214, 55.78874] }
    }
  ]
}
```

<div align="center">

**Choose a city to see demo places and prices in Russian.**

<a href="https://andzas.github.io/TripFlow/api/catalog.html#ru-saint-petersburg"><img width="178" src="../docs/art/cities/saint-petersburg.svg" alt="Saint Petersburg · Demo places and prices"></a>
<a href="https://andzas.github.io/TripFlow/api/catalog.html#ru-moscow"><img width="178" src="../docs/art/cities/moscow.svg" alt="Moscow · Demo places and prices"></a>
<a href="https://andzas.github.io/TripFlow/api/catalog.html#ru-nizhny-novgorod"><img width="178" src="../docs/art/cities/nizhny-novgorod.svg" alt="Nizhny Novgorod · Demo places and prices"></a>
<a href="https://andzas.github.io/TripFlow/api/catalog.html#ru-kazan"><img width="178" src="../docs/art/cities/kazan.svg" alt="Kazan · Demo places and prices"></a>

</div>

## One city, three representations

<a href="destinations.json"><picture><source media="(max-width: 640px)" srcset="../docs/art/flows/route-city-mobile.svg"><img width="100%" src="../docs/art/flows/route-city.svg" alt="A city name leads to a destination ID and a snapshot with coordinates"></picture></a>

1. **Catalog row.** The top-level `destinations` array stores names in Russian. [The demos](../Frontend/src/mock/boards.ts) import the file. The [.NET project](../Backend/src/TripFlow.Backend.csproj) copies it to the output directory, where [DestinationCatalog](../Backend/src/Storage.cs) reads it.
2. **Card input.** For Moscow, the editor sends `"destinationId": "ru-moscow"` inside `trip`. The backend resolves the ID and saves a snapshot with the card. Keeping that snapshot means a later catalog edit does not move an existing itinerary.
3. **Python input.** New tasks carry the name, country code and coordinates. [FastAPI startup](../API/src/tripflow_api/main.py) also builds a lookup for older requests that still use `destinationId`.

### Moscow in the shared file

<a href="destinations.json"><img align="right" width="310" src="../docs/art/cards/snapshot.svg" alt="Moscow · 55.75204° N, 37.61781° E"></a>

The pin represents the city center. Search uses the city, country code and coordinates. Region names help travelers tell two cities with the same name apart.

[Open the file](destinations.json) · [See the editor](../docs/images/parameters.png)

<br clear="both">

| Field | Example | Role |
|---|---|---|
| `id` | `ru-moscow` | Stable identifier for cards and stored tasks |
| `city`, `regionName`, `countryName` | Москва, Москва, Россия | Suggestion label |
| `countryCode` | `RU` | Two-letter country code |
| `coordinates` | `latitude` and `longitude` | City center |

C# saves the selected destination and flattens coordinates into `trip.destination`.

```json
{"city":"Москва","countryCode":"RU","latitude":55.75204,"longitude":37.61781}
```

## Why two sources can return one city

<a href="../Backend/src/DestinationSearch.cs"><img align="left" src="../docs/art/cards/lookup.svg" width="350" alt="City, country and separate coordinate thresholds"></a>

The [first catalog](https://github.com/AndZas/TripFlow/commit/ea37226f82fec4eb5b741fd46152cc6a59a5a420) provided IDs that could be stored on cards. [City search](https://github.com/AndZas/TripFlow/commit/bb01119de696cc304b7a604e1f6571bd948d337e) added external suggestions. A provider might place its pin a few streets away from the bundled one.

[C#](../Backend/src/DestinationSearch.cs) compares the country code and name, then checks each coordinate separately. A difference of exactly **0.1°** fails the strict comparison. Two cities that share a name can therefore remain distinct. The threshold applies to latitude and longitude separately.

<br clear="both">

## Test autocomplete

Open [Swagger](../Backend/README.md#swagger) on a local C# instance. `GET /api/destinations` is public. Sign in with a test account for search.

| Input | Expected [search behavior](../Backend/src/DestinationSearch.cs) |
|---|---|
| `GET /api/destinations/search?q=моск` | Moscow from the starter list. Matching ignores case. |
| Blank after trimming or over 120 characters | Validation error on `q` |
| Geoapify key missing or provider unavailable | Local matches, or `503` if none match |
| Geoapify available | Local matches first, then provider suggestions, up to seven results with the current catalog |

To suppress a duplicate provider result, the server checks country and city name. Both latitude and longitude must differ from the local entry by less than 0.1°. A previously saved provider ID reuses the suggestion stored in PostgreSQL.

## Trace a rate back to a spreadsheet

<a href="rosstat-budget-reference-2026-09.json"><img align="right" src="../docs/art/cards/reference.svg" width="350" alt="Moscow lunch metric 3606 comes from cell EG84"></a>

The [September 2026 snapshot](rosstat-budget-reference-2026-09.json) holds 373 territory rows. [Budget rates](../API/src/tripflow_api/budget_rates.py) maps Moscow to the official territory name. For lunch, metric `3606` points to column `EG`. Moscow is row `84`. The resulting quote keeps the sheet, cell, period and source URL.

Only positive amounts from a unique matching row qualify. For a matched city, local values take precedence over regional ones. [National estimates](../API/src/tripflow_api/price_levels.json) use separate price factors. The demo has its own [fixed rates](../Frontend/src/mock/card.ts).

The snapshot records a certificate verification exception during the original download. Verify the source workbook independently before refreshing it.

<br clear="both">

## Add a city

Add a row with a unique ID, a two-letter country code and numeric coordinates. Run `python -m json.tool data/destinations.json` from the repository root. Update the [map](#city-map) in both READMEs. GeoJSON lists longitude first, then latitude. Rebuild the client and C# app, restart Python and create a test card.

Keep existing IDs stable. Check [React](../Frontend/README.md), [C# search](../Backend/src/DestinationSearch.cs) and the [Python portal](../API/README.md#developer-portal). When adding cities, update the [planner examples](../Frontend/src/mock/card.ts) and [API demo catalog](../API/src/pages/catalog.js).

---

<div align="center">

[Code map](../README.md#code-map) · [Documentation](../docs/README.md)

<a href="../Frontend/README.md"><img width="116" src="../docs/art/tag-frontend.svg" alt="React"></a> <a href="../Backend/README.md"><img width="116" src="../docs/art/tag-dotnet.svg" alt="ASP.NET"></a> <a href="../API/README.md"><img width="116" src="../docs/art/tag-python.svg" alt="FastAPI"></a> <a href="../MCP/README.md"><img width="116" src="../docs/art/tag-agent.svg" alt="MCP"></a>

</div>
