<div align="center">

[English](README.md) · **Русский** · [TripFlow](../README.ru.md) · [Список городов](data/destinations.json)

<a href="../README.ru.md"><img width="100%" src="../docs/art/cities.svg" alt="TripFlow · Shared data"></a>

**Четыре города для клиента, C# и Python.**

</div>

[destinations.json](data/destinations.json) содержит стартовый список для локального демо, поиска в C# и кабинета Python. Он позволяет показать подсказки без ключа Geoapify. Расширенный поиск добавляет города за пределами списка.

## Один город в трёх представлениях

<a href="data/destinations.json"><picture><source media="(max-width: 640px)" srcset="../docs/art/route-city-mobile-ru.svg"><img width="100%" src="../docs/art/route-city-ru.svg" alt="По названию находим ID города и сохраняем снимок с координатами"></picture></a>

1. **Строка справочника.** В корневом массиве `destinations` хранятся русские названия. [Демо](../Frontend/TripFlow/mock/boards.ts) импортирует файл. [Проект .NET](../Backend/TripFlow.Backend.csproj) копирует его в папку сборки, откуда его читает [DestinationCatalog](../Backend/Storage.cs).
2. **Параметр карточки.** Для Москвы редактор отправляет `"destinationId": "ru-moscow"` внутри `trip`. Сервер находит запись по ID и сохраняет снимок вместе с карточкой. После правки справочника прежняя поездка сохранит свои координаты.
3. **Запрос Python.** Новые задачи получают название, код страны и координаты. [При запуске FastAPI](../API/tripflow_api/main.py) также создаётся таблица для старых запросов с `destinationId`.

### Москва в общем файле

<a href="data/destinations.json"><img align="right" width="310" src="../docs/art/snapshot-ru.svg" alt="Москва · 55.75204° N, 37.61781° E"></a>

Метка на схеме обозначает центр города. Для поиска важны три поля — название, код страны и координаты. Название региона поможет отличить города с одинаковыми именами.

[Открыть файл](data/destinations.json) · [Пример в интерфейсе](../docs/images/parameters.png)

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

## Проверка подсказок

Откройте [Swagger](../Backend/README.ru.md#проверка-через-swagger) с локальным сервером C#. Запрос `GET /api/destinations` доступен без входа. Для поиска войдите в тестовый аккаунт.

| Пример | Что вернёт [поиск](../Backend/DestinationSearch.cs) |
|---|---|
| `GET /api/destinations/search?q=моск` | Москва из общего списка. Регистр букв не важен. |
| Пустая строка после удаления пробелов или больше 120 символов | Ошибка проверки поля `q` |
| Нет ключа Geoapify или сервис недоступен | Совпадения из справочника, а если их нет, ответ `503` |
| Geoapify доступен | Сначала свои города, затем внешние подсказки, всего до семи вариантов при текущем справочнике |

Чтобы убрать повтор города из внешней выдачи, сервер сверяет страну и название. Разница по каждой координате должна быть меньше 0,1°. Повторную подсказку с сохранённым внешним ID сервер читает из PostgreSQL.

## Как добавить город

Добавьте запись с уникальным ID, двухбуквенным кодом страны и числовыми координатами. Выполните `python -m json.tool shared/data/destinations.json` из корня. Проверьте порядок широты и долготы, пересоберите клиент и C#, перезапустите Python и создайте пробную карточку.

При добавлении города сохраняйте прежние ID. Проверьте подсказку в [интерфейсе](../Frontend/TripFlow/README.ru.md), [поиск C#](../Backend/DestinationSearch.cs) и [кабинет Python](../API/docs/PORTAL.md). Для новых демонстрационных отелей и мест отдельно обновите [варианты демо](../Frontend/TripFlow/mock/card.ts). Для демо API добавьте места в [каталог](../API/pages/catalog.js).

---

<div align="center">

🧭 [Карта проекта](../README.ru.md#как-связаны-сервисы) &nbsp; [React](../Frontend/TripFlow/README.ru.md) · [C#](../Backend/README.ru.md) · [FastAPI](../API/README.ru.md) · [MCP](../MCP/README.ru.md) · **JSON**

</div>
