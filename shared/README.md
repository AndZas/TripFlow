<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [City list](data/destinations.json)

<a href="../README.md"><img width="100%" src="../docs/art/cities.svg" alt="TripFlow · Shared data"></a>

**Four cities shared by the client, C# and Python.**

</div>

[destinations.json](data/destinations.json) supplies suggestions for Moscow, Kazan, Saint Petersburg and Nizhny Novgorod without a Geoapify key. Configured servers can search beyond the starter list.

## One city, three representations

<a href="data/destinations.json"><picture><source media="(max-width: 640px)" srcset="../docs/art/route-city-mobile.svg"><img width="100%" src="../docs/art/route-city.svg" alt="A city name leads to a destination ID and a snapshot with coordinates"></picture></a>

1. **Catalog row.** The top-level `destinations` array stores names in Russian. [The demos](../Frontend/TripFlow/mock/boards.ts) import the file. The [.NET project](../Backend/TripFlow.Backend.csproj) copies it to the output directory, where [DestinationCatalog](../Backend/Storage.cs) reads it.
2. **Card input.** For Moscow, the editor sends `"destinationId": "ru-moscow"` inside `trip`. The backend resolves the ID and saves a snapshot with the card. Keeping that snapshot means a later catalog edit does not move an existing itinerary.
3. **Python input.** New tasks carry the name, country code and coordinates. [FastAPI startup](../API/tripflow_api/main.py) also builds a lookup for older requests that still use `destinationId`.

### Moscow in the shared file

<a href="data/destinations.json"><img align="right" width="310" src="../docs/art/snapshot.svg" alt="Moscow · 55.75204° N, 37.61781° E"></a>

The pin represents the city center. Search uses the city, country code and coordinates. Region names help travelers tell two cities with the same name apart.

[Open the file](data/destinations.json) · [See the editor](../docs/images/parameters.png)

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

## Test autocomplete

Open [Swagger](../Backend/README.md#swagger) on a local C# instance. `GET /api/destinations` is public. Sign in with a test account for search.

| Input | Expected [search behavior](../Backend/DestinationSearch.cs) |
|---|---|
| `GET /api/destinations/search?q=моск` | Moscow from the starter list. Matching ignores case. |
| Blank after trimming or over 120 characters | Validation error on `q` |
| Geoapify key missing or provider unavailable | Local matches, or `503` if none match |
| Geoapify available | Local matches first, then provider suggestions, up to seven results with the current catalog |

To suppress a duplicate provider result, the server checks country and city name. Both latitude and longitude must differ from the local entry by less than 0.1°. A previously saved provider ID reuses the suggestion stored in PostgreSQL.

## Add a city

Add a row with a unique ID, a two-letter country code and numeric coordinates. Run `python -m json.tool shared/data/destinations.json` from the repository root. Check latitude and longitude order, rebuild the client and C# app, restart Python and create a test card.

Keep existing IDs stable. Check [React](../Frontend/TripFlow/README.md), [C# search](../Backend/DestinationSearch.cs) and the [Python portal](../API/README.md#developer-portal). When adding cities, update the [planner examples](../Frontend/TripFlow/mock/card.ts) and [API demo catalog](../API/pages/catalog.js).

---

<div align="center">

🧭 [Code map](../README.md#code-map) &nbsp; [React](../Frontend/TripFlow/README.md) · [C#](../Backend/README.md) · [FastAPI](../API/README.md) · [MCP](../MCP/README.md) · **JSON**

</div>
