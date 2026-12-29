<div align="center">

[English](README.md) · **Русский** · [TripFlow](../README.ru.md) · [Карта городов](#карта-городов) · [Список городов](destinations.json) · [Ставки](#от-ставки-до-ячейки-таблицы)

<a href="../README.ru.md"><img width="100%" src="../docs/art/headers/cities.svg" alt="TripFlow · Shared data"></a>

**Четыре стартовых города и ставки для расчёта ежедневных расходов.**

</div>

## Карта городов

Четыре города из [справочника](destinations.json) доступны в подсказках без ключа Geoapify. Нажмите на метку, чтобы узнать ID города и найти место с бесплатным входом в демо.

```geojson
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": {"Город": "Санкт-Петербург", "ID": "ru-saint-petersburg", "Вход свободный": "Марсово поле", "marker-color": "#2755a2"},
      "geometry": { "type": "Point", "coordinates": [30.31413, 59.93863] }
    },
    {
      "type": "Feature",
      "properties": {"Город": "Москва", "ID": "ru-moscow", "Вход свободный": "Парк «Музеон»", "marker-color": "#116453"},
      "geometry": { "type": "Point", "coordinates": [37.61781, 55.75204] }
    },
    {
      "type": "Feature",
      "properties": {"Город": "Нижний Новгород", "ID": "ru-nizhny-novgorod", "Вход свободный": "Парк «Швейцария»", "marker-color": "#b04e25"},
      "geometry": { "type": "Point", "coordinates": [44.00205, 56.32867] }
    },
    {
      "type": "Feature",
      "properties": {"Город": "Казань", "ID": "ru-kazan", "Вход свободный": "Парк «Чёрное озеро»", "marker-color": "#684ba2"},
      "geometry": { "type": "Point", "coordinates": [49.12214, 55.78874] }
    }
  ]
}
```

<div align="center">

**Выберите город, чтобы открыть места и цены в демо.**

<a href="https://andzas.github.io/TripFlow/api/catalog.html#ru-saint-petersburg"><img width="178" src="../docs/art/cities/saint-petersburg-ru.svg" alt="Санкт-Петербург — места и цены в демо"></a>
<a href="https://andzas.github.io/TripFlow/api/catalog.html#ru-moscow"><img width="178" src="../docs/art/cities/moscow-ru.svg" alt="Москва — места и цены в демо"></a>
<a href="https://andzas.github.io/TripFlow/api/catalog.html#ru-nizhny-novgorod"><img width="178" src="../docs/art/cities/nizhny-novgorod-ru.svg" alt="Нижний Новгород — места и цены в демо"></a>
<a href="https://andzas.github.io/TripFlow/api/catalog.html#ru-kazan"><img width="178" src="../docs/art/cities/kazan-ru.svg" alt="Казань — места и цены в демо"></a>

</div>

## Один город в трёх представлениях

<a href="destinations.json"><picture><source media="(max-width: 640px)" srcset="../docs/art/flows/route-city-mobile-ru.svg"><img width="100%" src="../docs/art/flows/route-city-ru.svg" alt="По названию находим ID города и сохраняем снимок с координатами"></picture></a>

1. **Строка справочника.** В корневом массиве `destinations` хранятся русские названия. [Демо](../Frontend/src/mock/boards.ts) импортирует файл. [Проект .NET](../Backend/src/TripFlow.Backend.csproj) копирует его в папку сборки, откуда его читает [DestinationCatalog](../Backend/src/Storage.cs).
2. **Параметр карточки.** Для Москвы редактор отправляет `"destinationId": "ru-moscow"` внутри `trip`. Сервер находит запись по ID и сохраняет снимок вместе с карточкой. После правки справочника прежняя поездка сохранит свои координаты.
3. **Запрос Python.** Новые задачи получают название, код страны и координаты. [При запуске FastAPI](../API/src/tripflow_api/main.py) также создаётся таблица для старых запросов с `destinationId`.

### Москва в общем файле

<a href="destinations.json"><img align="right" width="310" src="../docs/art/cards/snapshot-ru.svg" alt="Москва · 55.75204° N, 37.61781° E"></a>

Метка на схеме обозначает центр города. Для поиска важны три поля — название, код страны и координаты. Название региона поможет отличить города с одинаковыми именами.

[Открыть файл](destinations.json) · [Пример в интерфейсе](../docs/images/parameters.png)

<br clear="both">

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

## Почему два источника дают один город

<a href="../Backend/src/DestinationSearch.cs"><img align="left" src="../docs/art/cards/lookup-ru.svg" width="350" alt="Название, страна и отдельная проверка каждой координаты"></a>

[Первый справочник](https://github.com/AndZas/TripFlow/commit/ea37226f82fec4eb5b741fd46152cc6a59a5a420) дал карточкам постоянные ID. [Расширенный поиск](https://github.com/AndZas/TripFlow/commit/bb01119de696cc304b7a604e1f6571bd948d337e) добавил внешние подсказки. Внешний источник может отметить центр того же города парой улиц дальше.

[C#](../Backend/src/DestinationSearch.cs) сверяет страну и название, затем каждую координату отдельно. Разница ровно **0,1°** уже не проходит строгую проверку. Так два одноимённых города могут остаться разными вариантами. Порог задан в градусах.

<br clear="both">

## Проверка подсказок

Откройте [Swagger](../Backend/README.ru.md#проверка-через-swagger) с локальным сервером C#. Запрос `GET /api/destinations` доступен без входа. Для поиска войдите в тестовый аккаунт.

| Пример | Что вернёт [поиск](../Backend/src/DestinationSearch.cs) |
|---|---|
| `GET /api/destinations/search?q=моск` | Москва из общего списка. Регистр букв не важен. |
| Пустая строка после удаления пробелов или больше 120 символов | Ошибка проверки поля `q` |
| Нет ключа Geoapify или сервис недоступен | Совпадения из справочника, а если их нет, ответ `503` |
| Geoapify доступен | Сначала свои города, затем внешние подсказки, всего до семи вариантов при текущем справочнике |

Чтобы убрать повтор города из внешней выдачи, сервер сверяет страну и название. Разница по каждой координате должна быть меньше 0,1°. Повторную подсказку с сохранённым внешним ID сервер читает из PostgreSQL.

## От ставки до ячейки таблицы

<a href="rosstat-budget-reference-2026-09.json"><img align="right" src="../docs/art/cards/reference-ru.svg" width="350" alt="Обед в Москве, показатель 3606 из ячейки EG84"></a>

В [срезе за сентябрь 2026 года](rosstat-budget-reference-2026-09.json) 373 строки территорий. [Поиск ставок](../API/src/tripflow_api/budget_rates.py) сопоставляет Москву с официальным названием. Для обеда показатель `3606` указывает на столбец `EG`. Москва занимает строку `84`. В ставке остаются лист, ячейка, период и ссылка на источник.

Подходят только положительные суммы из однозначно найденной строки. Городские значения имеют приоритет над региональными. Для оценки по стране есть [отдельные коэффициенты](../API/src/tripflow_api/price_levels.json). У демо свои [фиксированные ставки](../Frontend/src/mock/card.ts).

В метаданных исходной выгрузки указано, что при загрузке пропустили проверку сертификата. Перед обновлением независимо сверьте исходную таблицу.

<br clear="both">

## Как добавить город

Добавьте запись с уникальным ID, двухбуквенным кодом страны и числовыми координатами. Выполните `python -m json.tool data/destinations.json` из корня. Обновите [карту](#карта-городов) в обеих версиях README. В GeoJSON сначала указывайте долготу, затем широту. Пересоберите клиент и C#, перезапустите Python и создайте пробную карточку.

При добавлении города сохраняйте прежние ID. Проверьте подсказку в [интерфейсе](../Frontend/README.ru.md), [поиск C#](../Backend/src/DestinationSearch.cs) и [кабинет Python](../docs/PORTAL.md). Для новых демонстрационных отелей и мест отдельно обновите [варианты демо](../Frontend/src/mock/card.ts). Для демо API добавьте места в [каталог](../API/src/pages/catalog.js).

---

<div align="center">

[Карта проекта](../README.ru.md#как-связаны-сервисы) · [Документация](../docs/README.ru.md)

<a href="../Frontend/README.ru.md"><img width="116" src="../docs/art/tag-frontend.svg" alt="React"></a> <a href="../Backend/README.ru.md"><img width="116" src="../docs/art/tag-dotnet.svg" alt="ASP.NET"></a> <a href="../API/README.ru.md"><img width="116" src="../docs/art/tag-python.svg" alt="FastAPI"></a> <a href="../MCP/README.ru.md"><img width="116" src="../docs/art/tag-agent.svg" alt="MCP"></a>

</div>
