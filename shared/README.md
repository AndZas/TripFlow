<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [City list](data/destinations.json)

<a href="../README.md"><img width="100%" src="../docs/art/cities.svg" alt="TripFlow · Shared data"></a>

**Four cities shared by the client, C# and Python.**

</div>

[destinations.json](data/destinations.json) supplies suggestions for Moscow, Kazan, Saint Petersburg and Nizhny Novgorod without a Geoapify key. Configured servers can search beyond the starter list.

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

Keep existing IDs stable. Check [React](../Frontend/TripFlow/README.md), [C# search](../Backend/DestinationSearch.cs) and the [Python portal](../API/README.md#developer-portal). When adding cities, update the [planner examples](../Frontend/TripFlow/mock/card.ts) and [API demo catalog](../API/pages/catalog.js).
