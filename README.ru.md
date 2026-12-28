<div align="center">

[English](README.md) · **Русский** · [Документация](docs/README.ru.md) · [Сайт](https://andzas.github.io/TripFlow/) · [Руководство API](API/README.ru.md) · [Сообщить об ошибке](https://github.com/AndZas/TripFlow/issues/new/choose)

<a href="https://andzas.github.io/TripFlow/"><img width="100%" src="docs/art/headers/tripflow.svg" alt="TripFlow"></a>

**Предложите поездку, сравните расходы всей группы и проголосуйте за лучший план.**

<a href="https://andzas.github.io/TripFlow/"><img width="186" src="docs/art/demo-ru.svg" alt="Демо сайта"></a> &nbsp; <a href="https://andzas.github.io/TripFlow/api/"><img width="186" src="docs/art/portal-ru.svg" alt="Демо API"></a> &nbsp; <a href="https://github.com/AndZas/TripFlow/releases/latest"><img width="186" src="docs/art/zip-ru.svg" alt="Скачать ZIP"></a>

[![Checks](https://github.com/AndZas/TripFlow/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/AndZas/TripFlow/actions/workflows/checks.yml) [![Pages](https://github.com/AndZas/TripFlow/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/AndZas/TripFlow/actions/workflows/pages.yml) [![Release](https://img.shields.io/github/v/release/AndZas/TripFlow?color=226554&label=release)](https://github.com/AndZas/TripFlow/releases/latest) [![Contributors](https://img.shields.io/github/contributors/AndZas/TripFlow?color=7553bb)](https://github.com/AndZas/TripFlow/graphs/contributors) [![Issues](https://img.shields.io/github/issues/AndZas/TripFlow?color=ad521e)](https://github.com/AndZas/TripFlow/issues) [![MIT](https://img.shields.io/badge/license-MIT-22594a)](LICENSE)

</div>

<div align="center">

[Поездка](#одна-поездка-два-плана) · [Python API](#как-работает-api) · [Агент](#поездка-с-агентом) · [Скачать](#автономные-сборки) · [Запуск](#запуск-фронтенда-без-backend) · [Код](#как-связаны-сервисы) · [Команда](#команда)

</div>

## Одна поездка, два плана

<a href="https://andzas.github.io/TripFlow/"><img align="right" src="docs/art/cards/vote-ru.svg" width="365" alt="Два плана поездки в Москву с бюджетами и голосами"></a>

**Пять ночей или выходные?** Анна планирует поездку в Москву с бюджетом 75 000 ₽ на двоих. Максиму больше нравятся выходные у набережной. На общей доске видно, какой вариант поддерживают друзья.

[Войдите в TripFlow](https://andzas.github.io/TripFlow/) с учебным адресом `anna@example.test`. В разделе **Попробовать демо** откройте поездку в Москву и нажмите **Создать вариант поездки**. Черновик видит только автор. Для публикации достаточно города, дат, числа путешественников и бюджета.

[Доска с голосами](docs/images/votes.png) · [Выбор города](docs/images/parameters.png)

<br clear="both">

### Отель оставим, а куда сходим?

<a href="docs/images/hotel.png"><img align="left" src="docs/art/cards/stay-ru.svg" width="365" alt="Два номера по 2 700 ₽ на пять ночей"></a>

Выберите **Бульварный дом**. Два номера на пять ночей стоят **27 000 ₽**. Если попросить ещё варианты, выбранный отель останется в плане.

Добавьте городской музей за 650 ₽ с человека и бесплатный парк «Музеон». Если включить галерею без известной цены, итог покажет нижнюю границу расходов.

[Выбор отеля](docs/images/hotel.png) · [Места и билеты](docs/images/places.png)

<br clear="both">

### Хватит ли бюджета?

<a href="docs/images/budget.png"><img align="right" src="docs/art/cards/sum-ru.svg" width="365" alt="54 400 ₽ за двоих"></a>

Пять ночей означают шесть дней питания и поездок по городу. Вместе с билетами и резервом 10% получается **54 400 ₽**. Остаётся **20 600 ₽**. Дорогу до города считаем отдельно.

Опубликуйте вариант. Создайте ссылку-приглашение и откройте её в новой вкладке того же браузера. Войдите с другим адресом, например `max@example.test`, нажмите **Вступить** и проголосуйте. Если автор обновит план, голос сохранится. Максим сможет подтвердить его или снять.

[Смета](docs/images/budget.png) · [План поездки](docs/images/plan.png) · [На телефоне](docs/images/mobile.png)

<br clear="both">

> [!NOTE]
> [Сайт](https://andzas.github.io/TripFlow/) и [кабинет API](https://andzas.github.io/TripFlow/api/) используют учебные данные. Email служит именем профиля. Пароль можно оставить пустым. Поиск работает по [локальному справочнику городов](Frontend/src/mock/GEONAMES.md). Оба участника работают в одном браузере. Поездки сохраняются на устройстве до очистки данных сайта или нажатия **Очистить данные**. Для разных устройств нужен [backend](#локальный-запуск-с-backend).

## Как работает API

<a href="https://andzas.github.io/TripFlow/api/#console"><img align="left" src="docs/art/cards/request.svg" width="365" alt="От отправки запроса до результата"></a>

C# отправляет отдельные задачи на отели и места. FastAPI сверяет источники и возвращает цены. После выбора третья задача оценивает ежедневные расходы. C# добавляет отель и билеты один раз и проверяет версию карточки.

[Откройте консоль API](https://andzas.github.io/TripFlow/api/#console) и войдите с любым учебным адресом. Измените JSON и попробуйте повторить запрос с прежним ID. Симулятор работает в вашей вкладке.

[Руководство API](API/README.ru.md) · [Контракт](docs/CONTRACT.md) · [Исследования](docs/history.md)

<br clear="both">

## Поездка с агентом

<a href="MCP/README.ru.md"><img align="right" src="docs/art/cards/agent-card-ru.svg" width="365" alt="Черновик на троих за 77 100 ₽. Осталось 42 900 ₽"></a>

**А если поедем втроём?** В [локальном примере MCP](MCP/README.ru.md#показ-за-минуту) агент создаёт отдельный черновик на 10–15 июля. Он выбирает самый доступный отель с известной ценой, музей и бесплатный парк.

Из **120 000 ₽** остаётся **42 900 ₽**. Откройте доску, замените отель и посмотрите, как изменится остаток. Решение о публикации остаётся за вами.

[Сценарий агента](MCP/src/demo.mjs) · [Подключить агента](MCP/README.ru.md#подключение-агента)

<br clear="both">

## От города до сметы

<a href="#как-связаны-сервисы"><picture><source media="(max-width: 640px)" srcset="docs/art/flows/route-trip-mobile-ru.svg"><img width="100%" src="docs/art/flows/route-trip-ru.svg" alt="Справочник городов, план в React или MCP, подбор через FastAPI и итоговый расчёт в C#"></picture></a>

**Почему в плане иногда написано «от»?** Добавьте к музею и парку галерею без цены билета. Бесплатный парк добавляет ровно ноль, а билет в галерею ещё нужно уточнить. У прежнего плана останется минимум **54 400 ₽**, но свободный остаток уже неизвестен.

[Проверить в демо](https://andzas.github.io/TripFlow/) · [Как считаются билеты](Backend/README.ru.md#подбор-и-смета) · [Открыть справочник](data/README.ru.md)

## Автономные сборки

<p align="center">
<a href="https://github.com/AndZas/TripFlow/releases/latest/download/TripFlow-win-x64.zip"><img width="47%" src="docs/art/downloads/pack-windows-ru.svg" alt="Скачать ZIP · Windows x64"></a> &nbsp; <a href="https://github.com/AndZas/TripFlow/releases/latest/download/TripFlow-node.zip"><img width="47%" src="docs/art/downloads/pack-node-ru.svg" alt="Скачать ZIP · Node.js 24"></a>
</p>

[Релиз v1.3.1](https://github.com/AndZas/TripFlow/releases/tag/v1.3.1) · [Контрольные суммы](https://github.com/AndZas/TripFlow/releases/latest/download/SHA256SUMS.txt)

| Система | Как запустить |
|---|---|
| **Windows x64** | [Скачайте ZIP](https://github.com/AndZas/TripFlow/releases/latest/download/TripFlow-win-x64.zip), распакуйте целиком и откройте **Start-TripFlow.cmd**. Node.js уже внутри. |
| **macOS, Linux, Windows с Node.js 24** | [Скачайте компактный ZIP](https://github.com/AndZas/TripFlow/releases/latest/download/TripFlow-node.zip), распакуйте и выполните `node server.mjs` в папке `TripFlow`. |

Откройте ссылку из окна сервера, если браузер не запустился автоматически. В **«Поездке в Москву»** уже есть два плана и черновик. Для полного подбора выберите Москву. Можно зарегистрировать второго участника в приватном окне на том же компьютере и проверить приглашение.

> [!NOTE]
> Скачанные сборки работают без интернета. Сервер хранит данные в памяти до закрытия окна или `Ctrl+C`. Отели, места и ставки берутся из примеров. Для сохранения поездок между запусками используйте [версию с PostgreSQL](#локальный-запуск-с-backend).

## Запуск фронтенда без backend

Понадобится Node.js 24. Выполните из корня репозитория и нажмите **Открыть демо** по адресу Vite.

```sh
cd Frontend
npm ci
npm run dev
```

## Локальный запуск с backend

Для аккаунтов и постоянной базы нужны Docker с Linux-контейнерами и Node.js 24. В `Backend/.env` задайте `TRIPFLOW_POSTGRES_PASSWORD` со своим локальным паролем. Из корня выполните команды ниже.

```sh
docker compose -f Backend/compose.yaml up --build -d
cd Frontend
npm ci
npm run dev:backend
```

Проверьте [состояние C#](http://127.0.0.1:5080/api/health), откройте адрес Vite и зарегистрируйтесь. Для живого подбора укажите в `Backend/.env` ключ `API_TRIPFLOW` от [кабинета Python](docs/PORTAL.md#получение-api-ключа). Для расширенного поиска городов нужен `GEOAPIFY_API_KEY`. После изменения настроек пересоздайте контейнер backend. [Подробности интеграции](Backend/README.ru.md#связь-с-python) · [Запуск FastAPI](API/README.ru.md#локальный-запуск)

<details>
<summary>Внешние стенды и размещение</summary>

Студенческие стенды могут быть остановлены. Демо на GitHub Pages, ZIP-сборки и скриншоты доступны независимо от них.

- [Приложение на Amvera](https://tripflow-web-vitaly113.waw0.amvera.dev/) · [Размещение React и C#](Backend/README.ru.md#деплой-tripflow-на-amvera)
- [Кабинет Python](https://tripflow-api-x1p5.onrender.com/portal) · [Swagger](https://tripflow-api-x1p5.onrender.com/docs) · [Размещение на Render](API/README.ru.md#размещение-на-render)

</details>

## Как связаны сервисы

| Компонент | Что внутри |
|---|---|
| <a href="Frontend/README.ru.md"><img width="130" src="docs/art/tag-frontend.svg" alt="Frontend"></a> | React 19, TypeScript, Vite, пошаговый редактор и автономная сборка |
| <a href="Backend/README.ru.md"><img width="130" src="docs/art/tag-dotnet.svg" alt="Backend"></a> | Аккаунты, приглашения, права, голоса, версии карточки, фоновый опрос API и итоговая смета |
| <a href="API/README.ru.md"><img width="130" src="docs/art/tag-python.svg" alt="Python API"></a> | Разбор пожеланий, поиск с проверкой источников, оценка расходов, повторное использование результатов и кабинет разработчика |
| <a href="MCP/README.ru.md"><img width="130" src="docs/art/tag-agent.svg" alt="MCP"></a> | Управление поездкой из агента, локальная демонстрация и подключение к C# |
| <a href="data/README.ru.md"><img width="130" src="docs/art/tag-data.svg" alt="Общие данные"></a> | Города, координаты и справочные ставки ежедневных расходов |

<details><summary>Схема обмена</summary>

```mermaid
flowchart LR
    R["React · TypeScript"] -->|"/api"| C["ASP.NET Core"]
    M["MCP · Code Mode"] --> C
    C --> DB[("PostgreSQL")]
    C -->|"Задачи и опрос"| P["FastAPI"]
    P --> S["DeepSeek · Geoapify · веб-источники"]
    P --> D["Ставки расходов и кэш"]
```

</details>

## Команда

Мы сделали TripFlow втроём как курсовой проект. У каждого была своя часть, а проверяли мы их вместе на одной поездке. Один участник собирает план, второй голосует, затем автор меняет отель. Важно, чтобы новая смета и уже отданный голос остались на своих местах.

<div align="center">

<a href="https://github.com/AndZas"><img width="77" height="77" src="docs/art/profile-AndZas.svg" alt="@AndZas"></a> &nbsp; &nbsp; <a href="https://github.com/am1rch1k"><img width="77" height="77" src="docs/art/profile-am1rch1k.svg" alt="@am1rch1k"></a> &nbsp; &nbsp; <a href="https://github.com/VitalyLoktev"><img width="77" height="77" src="docs/art/profile-VitalyLoktev.svg" alt="@VitalyLoktev"></a>

[@AndZas](https://github.com/AndZas) · Python &amp; MCP &nbsp; / &nbsp; [@am1rch1k](https://github.com/am1rch1k) · React &nbsp; / &nbsp; [@VitalyLoktev](https://github.com/VitalyLoktev) · C#

</div>

[Вклад участников](https://github.com/AndZas/TripFlow/graphs/contributors) · [Как помочь](CONTRIBUTING.md) · [Общение](CODE_OF_CONDUCT.md) · [Доступность](ACCESSIBILITY.md) · [Безопасность](SECURITY.md)

[Документация](docs/README.ru.md) · [Ранние требования](docs/mvp-functional-requirements.md) · [Исследования](docs/history.md) · [Лицензия MIT](LICENSE)

Фотографии номеров взяты из учебного макета. Снимок парка «Музеон» — [Perituss, CC0 1.0](https://commons.wikimedia.org/wiki/File:Moscow_2026-08-26_059.jpg). Для сторонних данных действуют [условия источников](docs/EXTERNAL_APIS.md).

[↑ К началу обзора](#одна-поездка-два-плана)
