<div align="center">

[English](README.md) · **Русский** · [TripFlow](../README.ru.md) · [Backend](../Backend/README.ru.md) · [Редактор](#что-происходит-при-выборе-отеля) · [Запуск](#локальный-запуск) · [Сборка](#сборка)

<a href="../README.ru.md"><img width="100%" src="../docs/art/headers/web.svg" alt="TripFlow React"></a>

**Соберите план, проверьте общую сумму и опубликуйте вариант на доске.**

<a href="https://andzas.github.io/TripFlow/"><img width="186" src="../docs/art/demo-ru.svg" alt="Демо сайта"></a> &nbsp; <a href="https://github.com/AndZas/TripFlow/releases/latest"><img width="186" src="../docs/art/zip-ru.svg" alt="Скачать ZIP"></a>

</div>

## Демо на GitHub Pages

<a href="../docs/images/places.png"><img align="right" src="../docs/art/cards/editor-ru.svg" width="365" alt="Музей и бесплатный парк для двоих"></a>

[Откройте TripFlow](https://andzas.github.io/TripFlow/). Введите тестовый email и оставьте пароль пустым. Вход и регистрация с одинаковым адресом открывают один профиль. Откройте демо поездки в Москву либо создайте свой дашборд. Создайте ссылку-приглашение и вставьте её в адресную строку новой вкладки того же браузера. Войдите под другим адресом и нажмите **Вступить**.

Подсказки объединяют четыре исходных города и [выборку GeoNames](src/mock/GEONAMES.md). Попробуйте «Сочи» или «Sochi». Карточка запоминает название города и координаты.

Профили, карточки, выбор, сметы и голоса сохраняются в IndexedDB этого браузера. Каждое изменение выполняется в одной транзакции. Вызовов C#, FastAPI и внешних поставщиков в этом режиме нет. Сброс удаляет все местные тестовые аккаунты и поездки.

<br clear="both">

## Что происходит при выборе отеля

<a href="src/pages/dashboard/ui/CardPlanner.tsx"><picture><source media="(max-width: 640px)" srcset="../docs/art/flows/route-web-mobile-ru.svg"><img width="100%" src="../docs/art/flows/route-web-ru.svg" alt="Параметры, сохранение выбора, опрос карточки и вывод сметы"></picture></a>

1. **Параметры.** [CardPlanner](src/pages/dashboard/ui/CardPlanner.tsx) сохраняет изменения и запрашивает полную карточку. Если ещё нет ни отелей, ни мест, функция `missingTarget` запрашивает обе категории. Для поездки одним днём она пропускает отели.
2. **Выбор.** [PlannerChoices](src/pages/dashboard/ui/PlannerChoices.tsx) показывает варианты. [Клиент доски](src/pages/dashboard/api/dashboard.ts) передаёт `id` выбранного отеля. Для мест одно нажатие на флажок отправляет весь обновлённый список ID.
3. **Ожидание.** Пока у отелей, мест или сметы есть статус `pending`, редактор планирует обновление через 1,2 секунды в демо или 2,5 секунды при подключении к C#. Следующее действие отменяет текущий опрос. Если ответ на запуск подбора потерялся, редактор читает карточку и проверяет, началась ли работа.
4. **Результат.** [PlanSummary](src/pages/dashboard/ui/PlanSummary.tsx) подписывает нижнюю границу как известный минимум и скрывает остаток при `remainingRub: null`. Устаревшую смету нужно пересчитать. Сначала разберитесь с вариантами, отмеченными `needsReview`.

### Куда уходит запрос

[Маршрутизатор](src/app/main.tsx) использует `HashRouter` на Pages. Так при обновлении страницы по прямой ссылке открывается статическое приложение. В остальных сборках работает `BrowserRouter`. [Клиент](src/shared/api/client.ts) берёт текущую сессию из `sessionStorage` и выбирает обработчик.

| Режим | Путь запроса | Что остаётся после обновления вкладки |
|---|---|---|
| Pages | [browserRequest](src/mock/browser.ts) → IndexedDB | Тестовые профили и планы в этом браузере |
| Демо Vite или ZIP | `/api` → [обработчик Node](src/mock/api.ts) | Доски до остановки процесса |
| С сервером | `/api` → [C#](../Backend/README.ru.md) → PostgreSQL | Поездки сохраняются и после перезапуска |

**Проверка на один день.** Укажите одинаковые даты начала и конца. Выберите бесплатный парк, затем добавьте место без цены билета. Сравните известный минимум с прежней суммой. [Расчёт в демо](src/mock/card.ts) учтёт один день питания и транспорта и ноль ночей.

## Зачем городу ID

<a href="src/pages/dashboard/ui/TripParameters.tsx"><img align="left" src="../docs/art/cards/autocomplete-ru.svg" width="350" alt="Подсказка «Москва» сохраняется как ru-moscow"></a>

Введите часть названия в [форме](src/pages/dashboard/ui/TripParameters.tsx). Сначала появятся местные варианты. Через **250 мс** клиент запросит подсказки. При новом вводе он отменяет таймер и запрос, а перед выводом сравнивает текст ответа с текущим запросом.

[Подсказки в форме](https://github.com/AndZas/TripFlow/commit/6c2fd07a20dfbf695d250d8c1a6116fed843c1d6) сохраняют выбранный город, даже если его нет в новой выдаче. Список объединяется по ID. Выбор строки задаёт `destinationId`. Одного текста для сохранения недостаточно.

<br clear="both">

## Локальный запуск

Все команды выполняются в `Frontend` на Node.js 24. При первом запуске выполните `npm ci`. Скопируйте репозиторий целиком, поскольку демо читает [общие данные](../data/README.ru.md).

| Команда | Где хранятся данные | Что открыть |
|---|---|---|
| `npm run dev` | В памяти процесса Vite | Адрес Vite → **Открыть демо** или `/dashboards/demo` |
| `npm run dev:backend` | В PostgreSQL через C# | Адрес Vite → регистрация. Сначала [запустите backend](../Backend/README.ru.md#запуск-для-показа-через-docker). |
| `npm run build:demo` | В памяти отдельного сервера | `node portable-dist/server.mjs`, затем адрес из терминала |

Vite проксирует `/api` в C# на `http://127.0.0.1:5080`. Для другого сервера перед запуском задайте `TRIPFLOW_BACKEND_URL`. Ключами TripFlow и Geoapify управляет backend. Все переменные, попавшие в клиентскую сборку, доступны в браузере.

## Что произойдёт при запоздалом ответе?

<a href="src/pages/dashboard/ui/Dashboard.tsx"><img align="right" src="../docs/art/cards/versions-ru.svg" width="350" alt="Голос сохраняется после смены версии карточки"></a>

Анна меняет отель, пока у Максима открыта доска. [Dashboard.updateCard](src/pages/dashboard/ui/Dashboard.tsx) пропускает ответы для старых версий и для карточек, которые уже удалили в этом окне.

В ответе на голосование полей может быть меньше, чем в редакторе. При **равных версиях** React сохраняет подбор, выбор и смету, если они отсутствуют в ответе. При новой версии заменяет карточку целиком. Так голос не стирает детали, а запоздалый опрос не возвращает прежний отель.

<br clear="both">

## Проверка вдвоём

1. Откройте демо. Создайте приглашение на доске и скопируйте ссылку в приватное окно на том же компьютере. Зарегистрируйте второго тестового пользователя. Если потребуется, снова откройте ссылку после входа.
2. У автора создайте вариант для Москвы, выберите две даты, отель и два места. Проверьте стоимость и опубликуйте вариант. Обновите доску второго участника.
3. Проголосуйте за карточку и измените план у автора. У второго участника после обновления останется голос и появится предложение проверить изменения.

В текущем исходном коде есть примеры для всех четырёх городов справочника. В скачиваемой версии 1.3.1 полный подбор доступен для Москвы. В демо нет внешнего поиска и бронирования. В локальных версиях с сервером Node.js тестовые аккаунты и изменения исчезают после остановки процесса.

## Где менять поведение

| Файл | Ответственность |
|---|---|
| [main.tsx](src/app/main.tsx) | Маршруты входа, приглашения и дашборда |
| [client.ts](src/shared/api/client.ts) | Сессия вкладки, запросы и ошибки HTTP |
| [Dashboard.tsx](src/pages/dashboard/ui/Dashboard.tsx) | Карточки, права на действия и голоса |
| [CardPlanner.tsx](src/pages/dashboard/ui/CardPlanner.tsx) | Переходы между шагами, сохранение выбора и опрос |
| [PlanSummary.tsx](src/pages/dashboard/ui/PlanSummary.tsx) | Отель, состав расходов и нижняя граница |
| [src/mock/boards.ts](src/mock/boards.ts) и [src/mock/card.ts](src/mock/card.ts) | Общие правила демо, выбор, голосование и расчёт |
| [src/mock/api.ts](src/mock/api.ts) · [src/mock/browser.ts](src/mock/browser.ts) | Обработчик Node.js и локальное хранилище для Pages |

## Один редактор и три сборки

<a href="src/portable/build.mjs"><img align="left" src="../docs/art/cards/bundles-ru.svg" width="350" alt="Папки dist, portable-dist и pages-dist"></a>

В обычной сборке клиент попадает в [wwwroot сервера C#](../Backend/Dockerfile). [Переносная сборка](https://github.com/AndZas/TripFlow/commit/05d1a0006c5678292d4235cce79a546309902b57) отдельно упаковывает сервер Node и клиент. Сервер отдаёт сайт и его локальный API на одном порту компьютера.

На [Pages](https://andzas.github.io/TripFlow/) нет процесса Node. [browser.ts](src/mock/browser.ts) читает и меняет доску в одной транзакции IndexedDB. У вкладок общие данные и отдельные сессии. Оба варианта демо вызывают [одни функции доски](src/mock/boards.ts).

<br clear="both">

## Сборка

<a href="src/portable/build.mjs"><img align="right" width="350" src="../docs/art/cards/portable-ru.svg" alt="Клиент, локальный сервер и лицензии в portable-dist"></a>

`npm run build` проверяет типы и создаёт `dist/` для подключения к C#. В [Dockerfile](../Backend/Dockerfile) результат копируется в `wwwroot`. Для локального просмотра используйте `npm run preview` с запущенным C#.

[Сценарий сборки](src/portable/build.mjs) упаковывает сервер и клиент в `portable-dist/`. Для передачи другому человеку скопируйте всю папку. Для Windows x64 в архив релиза добавлены официальный `node.exe` и его лицензия. [Сервер](src/portable/server.ts) выбирает свободный порт на `127.0.0.1`. Ключ `--no-browser` отключает автоматическое открытие вкладки в Windows.

<br clear="both">

```sh
npm run build:demo
npm run test:demo
node portable-dist/server.mjs --no-browser
```

### Проверка статической версии

Сборка включает [демо сайта](http://127.0.0.1:8000/) и [кабинет API](http://127.0.0.1:8000/api/). Для кабинета используются [исходники портала и симулятор](../API/src/pages/README.ru.md). [Проверка API в Chrome](tests/api-pages.test.mjs) запрещает сетевые запросы к сервисам.

В `Frontend` выполните команды ниже. Для браузерного теста нужен установленный Google Chrome.

```sh
npm run build:pages
npm run test:pages
python -m http.server 8000 --bind 127.0.0.1 --directory pages-dist
```

Перейдите по адресу [локального демо](http://127.0.0.1:8000/). Для размещения в подпапке сборка использует относительные пути и HashRouter. [Сценарий Pages](../.github/workflows/pages.yml) собирает приложение, запускает [проверку в Chrome](tests/pages.test.mjs) и публикует оба интерфейса из `main`. В Git готовые файлы сборки не добавляются.

Для отсутствующих страниц в `/TripFlow/` и `/TripFlow/api/` GitHub Pages возвращает [404.html](404.html). В кабинете первой идёт ссылка на API. Неизвестные маршруты планировщика после `#/` открывают ту же страницу в браузере. Локальный сервер Python показывает собственную ошибку, поэтому [пример страницы](http://127.0.0.1:8000/404.html) откройте напрямую.

---

<div align="center">

[Карта проекта](../README.ru.md#как-связаны-сервисы) · [Документация](../docs/README.ru.md)

<a href="../Backend/README.ru.md"><img width="116" src="../docs/art/tag-dotnet.svg" alt="ASP.NET"></a> <a href="../API/README.ru.md"><img width="116" src="../docs/art/tag-python.svg" alt="FastAPI"></a> <a href="../MCP/README.ru.md"><img width="116" src="../docs/art/tag-agent.svg" alt="MCP"></a> <a href="../data/README.ru.md"><img width="116" src="../docs/art/tag-data.svg" alt="JSON"></a>

</div>
