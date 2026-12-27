<div align="center">

[English](README.md) · **Русский** · [TripFlow](../README.ru.md) · [Список городов](data/destinations.json)

<a href="../README.ru.md"><img width="100%" src="../docs/art/cities.svg" alt="TripFlow · Shared data"></a>

**Четыре города для клиента, C# и Python.**

</div>

[destinations.json](data/destinations.json) содержит стартовый список для локального демо, поиска в C# и кабинета Python. Он позволяет показать подсказки без ключа Geoapify. Расширенный поиск добавляет города за пределами списка.

| Поле | Пример | Назначение |
|---|---|---|
| `id` | `ru-moscow` | Постоянный ID в карточках и сохранённых задачах |
| `city`, `regionName`, `countryName` | Москва, Москва, Россия | Подпись подсказки |
| `countryCode` | `RU` | Двухбуквенный код страны |
| `coordinates` | `latitude` и `longitude` | Центр города |

Для нового запроса C# сохраняет снимок города и преобразует его в объект `trip.destination`. Координаты переходят на один уровень с названием города.

```json
{"city":"Москва","countryCode":"RU","latitude":55.75204,"longitude":37.61781}
```

При добавлении города сохраняйте прежние ID. Проверьте подсказку в [интерфейсе](../Frontend/TripFlow/README.ru.md), [поиск C#](../Backend/DestinationSearch.cs) и [кабинет Python](../API/docs/PORTAL.md). Для новых демонстрационных отелей и мест отдельно обновите [варианты демо](../Frontend/TripFlow/mock/card.ts). Для демо API добавьте места в [каталог](../API/pages/catalog.js).
