<div align="center">

[English](README.md) · **Русский** · [TripFlow](../README.ru.md) · [Docker](#запуск-для-показа-через-docker) · [Swagger](#проверка-через-swagger) · [Python](#связь-с-python) · [Тесты](#интеграционная-проверка)

<a href="../README.ru.md"><img width="100%" src="../docs/art/headers/backend.svg" alt="TripFlow Backend"></a>

**Аккаунты, общие доски, голоса и версии сметы.**

</div>

<a href="https://andzas.github.io/TripFlow/demo/"><img align="right" src="../docs/art/cards/versions-ru.svg" width="365" alt="Максим подтверждает голос после смены отеля"></a>

ASP.NET Core Minimal API на .NET 10 отвечает за аккаунты, приглашения, карточки и голоса. EF Core хранит состояние в PostgreSQL. После перезапуска фоновая служба продолжает опрос принятых задач Python.

Автор может опубликовать вариант до расчёта. Если участник проголосовал за версию 3, а автор изменил выбор и сохранил версию 4, голос остаётся в счётчике. Клиент видит `myVoteNeedsReview` и предлагает подтвердить или снять голос. Результат сметы для версии 3 не применяется к версии 4.

<br clear="both">

## Может ли старый ответ изменить новый план?

<a href="src/PythonIntegration.cs"><picture><source media="(max-width: 640px)" srcset="../docs/art/flows/route-backend-mobile-ru.svg"><img width="100%" src="../docs/art/flows/route-backend-ru.svg" alt="Проверка доступа, запись задачи, опрос Python и сверка версии и ID"></picture></a>

Анна выбрала отель в **версии 3** и поменяла даты до получения сметы. Проследим за запросом на сервере.

1. [Dashboards](src/Dashboards.cs) проверяет участие в доске и авторство. Другой участник может голосовать за опубликованный план. Сохранить отель в карточке Анны может только она.
2. [CardPlanning](src/CardPlanning.cs) фиксирует тело запроса, ID задачи, срок ожидания и текущую версию. [PostgresStore](src/PostgresStore.cs) сохраняет их в базе. После перезапуска сервер продолжит ту же задачу.
3. [PythonTaskWorker](src/PythonTaskWorker.cs) раз в секунду проверяет незавершённые задачи. Время следующей попытки определяет, какие из них пора обработать. Для принятой задачи сервер отправляет GET по адресу из `Location`. Если подтверждение потерялось, можно повторить POST с прежним телом и ID.
4. [PythonIntegration](src/PythonIntegration.cs) сверяет версию карточки и активный ID в нужной очереди. Только подходящий результат сметы попадает в [PlanningBudget.Calculate](src/PlanningModels.cs).

| Когда пришёл ответ | Что произойдёт |
|---|---|
| Версия 3, та же задача сметы | Сервер сложит ежедневные расходы, проживание группы и билеты. Сумму на человека округлит вверх. |
| Версия 3, в очереди другая задача | Прежний результат пропускается. Совпадения версии недостаточно. |
| Версия 4 после изменения дат | План версии 4 сохранится. Нужно проверить прежний выбор и обновить смету. |

**Отдельная проверка голоса.** После публикации версии 4 отправьте `{"cardVersion":3}` в маршрут голосования. Сервер вернёт `409`. Прочитайте карточку и подтвердите голос с `{"cardVersion":4}`, если вариант всё ещё подходит. Счётчик при повторном подтверждении не увеличится. [Интеграционные сценарии](tests/planning.test.mjs)

## Жизненный цикл карточки

| Действие | Где искать реализацию |
|---|---|
| Вход, выдача и завершение сессии | [Accounts.cs](src/Accounts.cs) |
| Проверка членства, приглашение, публикация и голосование | [Dashboards.cs](src/Dashboards.cs) |
| Подсказки городов и координаты | [DestinationSearch.cs](src/DestinationSearch.cs) |
| Сохранение выбора и итоговая стоимость | [CardPlanning.cs](src/CardPlanning.cs) |
| Отправка запроса и проверка результата | [PythonIntegration.cs](src/PythonIntegration.cs) · [PythonTaskWorker.cs](src/PythonTaskWorker.cs) |
| Доступ к PostgreSQL и изменения схемы | [PostgresStore.cs](src/PostgresStore.cs) · [Миграции](src/Migrations/) |

## Как сервер согласует записи

<a href="src/PostgresStore.cs"><img align="left" src="../docs/art/cards/writes-ru.svg" width="350" alt="Повторяемое чтение и блокировка на время записи"></a>

После [перехода на PostgreSQL](https://github.com/AndZas/TripFlow/commit/5df536ab136f84905dfac84df656ad2eabd82f3e) правки карточек и ответы фоновых задач попадают в одно хранилище. [PostgresStore](src/PostgresStore.cs) открывает контекст EF Core на каждую операцию. Чтение с `RepeatableRead` без отслеживания изменений даёт единый снимок для нескольких запросов.

Записи берут общую блокировку до конца транзакции. Только **2xx** приводит к сохранению. Так проще согласовать параллельные правки, но даже разные доски ждут друг друга. Сетевой вызов выполняется вне транзакции записи.

[Program.cs](src/Program.cs) применяет [миграции](src/Migrations/) при старте. Они создают базовую схему и обновляют существующую.

<br clear="both">

## Запуск для показа через Docker

Запустите Docker Desktop с поддержкой Linux-контейнеров и укажите локальный пароль базы в `Backend/.env` через `TRIPFLOW_POSTGRES_PASSWORD`. Скопируйте репозиторий целиком. Backend использует общий справочник направлений. Из папки `Backend/` выполните:

```powershell
docker compose up --build -d
```

При первой сборке Docker скачает образы .NET и пакеты NuGet. Когда команда завершится, откройте [Swagger UI](http://127.0.0.1:5080/swagger) и проверьте `GET /api/health`. Для показа можно зарегистрировать тестового пользователя и создать дашборд по шагам ниже.

Compose запускает PostgreSQL и Backend в режиме `Development` со Swagger. При первом старте Backend применяет миграции к пустой базе. Данные PostgreSQL сохраняются в томе `postgres-data` после `docker compose down`.

Если Swagger не открывается, проверьте `docker compose ps` и `docker compose logs backend`. После показа остановите сервер командой `docker compose down`.

## Запуск Backend через .NET

Для локального запуска нужен .NET 10 SDK. Из каталога `Backend/` поднимите базу в Docker и запустите Backend:

```powershell
docker compose up -d --wait postgres
dotnet run --project .\src\TripFlow.Backend.csproj -- --urls http://127.0.0.1:5080 --environment Development
```

## Локальный PostgreSQL через Docker Desktop

В `Backend/.env` задайте `TRIPFLOW_POSTGRES_PASSWORD` с локальным паролем. Запустите Docker Desktop и выполните из `Backend/`:

```powershell
docker compose up -d --wait postgres
docker compose exec postgres psql -U tripflow -d tripflow -c "SELECT 1;"
```

При первом запуске Docker скачает образ PostgreSQL 18. С компьютера база доступна на `127.0.0.1:5433`, имя базы и пользователь — `tripflow`. Порт можно изменить через `TRIPFLOW_POSTGRES_PORT`. Для другого сервера или отдельной тестовой базы задайте строку подключения через `ConnectionStrings__TripFlow` при запуске через .NET.

`docker compose stop postgres` остановит базу. `docker compose down postgres` удалит контейнер с сохранением тома `postgres-data`. Удаление самого тома удаляет данные PostgreSQL.

## Деплой TripFlow на Render

[Blueprint](render.yaml) описывает один Docker Web Service с React и C# Backend и отдельную PostgreSQL. React обращается к `/api` на том же домене. Backend применяет миграции при старте и использует `TRIPFLOW_DATABASE_URL`, который Render берёт из настроек базы.

1. В Render Dashboard выберите **New → Blueprint** и подключите репозиторий TripFlow.
2. Выберите ветку с файлами деплоя и укажите `Backend/render.yaml` в **Blueprint Path**.
3. В поле `PythonApi__ApiKey` укажите ключ TripFlow Python API, а в `GEOAPIFY_API_KEY` — ключ для поиска городов. Оба ключа остаются в C# Backend.
4. Убедитесь, что Web Service и PostgreSQL выбраны на плане **Free**, затем запустите деплой. По завершении откройте выданный Render адрес и проверьте `/api/health`.

Перед созданием базы проверьте срок хранения данных и условия тарифа. [Настройка Blueprint](https://render.com/docs/infrastructure-as-code) · [Условия бесплатного тарифа](https://render.com/docs/free)

## Деплой TripFlow на Amvera

[Конфигурация Amvera](../amvera.yaml) собирает React и C# Backend через `Backend/Dockerfile` из корня репозитория. Приложение слушает порт 8080, React обращается к `/api` на том же домене.

Создайте приложение и управляемую PostgreSQL в одном регионе. При создании базы укажите имя базы и пользователя `tripflow`. Публичный домен нужен приложению. Для подключения к базе возьмите внутренний домен для чтения и записи из вкладки «Домены». [Docker](https://docs.amvera.ru/applications/configuration/docker.html) · [PostgreSQL](https://docs.amvera.ru/databases/postgreSQL.html)

| Имя | Тип | Значение |
|---|---|---|
| `TRIPFLOW_POSTGRES_HOST` | Переменная | Внутренний домен базы, например `cnpg-tripflow-db-rw` |
| `TRIPFLOW_POSTGRES_PORT` | Переменная | `5432` |
| `TRIPFLOW_POSTGRES_PASSWORD` | Секрет | Пароль пользователя базы |
| `API_TRIPFLOW` | Секрет | Ключ TripFlow Python API для подбора и сметы |
| `GEOAPIFY_API_KEY` | Секрет | Ключ поиска городов за пределами общего справочника |

Загрузите ветку релиза из корня репозитория. После запуска проверьте `/api/health` на публичном домене приложения. Backend применит миграции при старте. [Деплой из Git](https://docs.amvera.ru/applications/git/secondary-origin.html) · [Переменные и секреты](https://docs.amvera.ru/applications/configuration/variables.html)

## Проверка через Swagger

<a href="http://127.0.0.1:5080/swagger"><img align="right" width="350" src="../docs/art/cards/swagger-flow-ru.svg" alt="Проверка сервера, вход, профиль и создание доски"></a>

Откройте [Swagger UI](http://127.0.0.1:5080/swagger). Страница доступна в режиме `Development`.

1. Разверните `GET /api/health`, нажмите **Try it out**, затем **Execute**. Ответ `200` с `{"status":"ok"}` означает, что Backend работает и база доступна.
2. Откройте `POST /api/auth/register`. Нажмите **Try it out** и введите тестовые email и пароль, например `{"email":"swagger@example.test","password":"local-example-password"}`. Если аккаунт уже создан, используйте `POST /api/auth/login` с теми же данными.
3. Скопируйте `accessToken` из ответа. Нажмите **Authorize** и вставьте токен как есть, без префикса `Bearer`.
4. Вызовите `GET /api/auth/me`, чтобы проверить вход. Затем попробуйте `POST /api/dashboards` с телом `{"name":"Поездка в Москву"}` и посмотрите результат через `GET /api/dashboards`.

<br clear="both">

Запросы из Swagger сохраняются в той же базе, которую использует приложение. При первом запуске после перехода с JSON зарегистрируйте аккаунт заново.

Проверка запуска без Swagger:

```powershell
Invoke-RestMethod http://127.0.0.1:5080/api/health
```

API принимает JSON с `Content-Type: application/json`. После регистрации или входа передавайте полученный `accessToken` в заголовке `Authorization: Bearer <accessToken>`. Доступ к дашборду получают его владелец и зарегистрированные участники, вступившие по приглашению.

<details>
<summary>Все 24 маршрута</summary>

| Метод и путь | Действие |
|---|---|
| `GET /api/health` | Проверить доступность сервера |
| `GET /api/destinations` | Получить направления из общего справочника |
| `GET /api/destinations/search?q=Киото` | Найти город по названию. Требует сессию. Передайте `id` выбранной подсказки в `trip.destinationId` при сохранении карточки |
| `POST /api/auth/register` | Создать аккаунт и сессию. Тело с `email` и `password` |
| `POST /api/auth/login` | Войти. Тело с `email` и `password` |
| `GET /api/auth/me` | Получить идентификатор и email своего аккаунта |
| `POST /api/auth/logout` | Завершить текущую сессию |
| `GET /api/dashboards` | Получить список своих дашбордов |
| `POST /api/dashboards` | Создать дашборд. Тело с `name` и необязательным `description` |
| `GET /api/dashboards/{id}` | Получить дашборд с опубликованными карточками и своими черновиками |
| `DELETE /api/dashboards/{id}` | Удалить дашборд со всеми карточками. Доступно владельцу |
| `POST /api/dashboards/{id}/invite` | Выпустить токен приглашения. Доступно владельцу. Предыдущий токен перестаёт действовать |
| `POST /api/dashboards/join` | Вступить по приглашению. Тело с `token` |
| `POST /api/dashboards/{id}/cards` | Создать черновик с параметрами поездки |
| `GET /api/dashboards/{id}/cards/{cardId}` | Прочитать карточку |
| `PUT /api/dashboards/{id}/cards/{cardId}` | Заменить параметры поездки. Доступно автору |
| `DELETE /api/dashboards/{id}/cards/{cardId}` | Удалить черновик или опубликованную карточку. Доступно автору |
| `POST /api/dashboards/{id}/cards/{cardId}/publish` | Опубликовать карточку. Доступно автору |
| `POST /api/dashboards/{id}/cards/{cardId}/generation` | Запустить подбор или запросить дополнительные варианты |
| `PUT /api/dashboards/{id}/cards/{cardId}/hotel` | Сохранить выбор отеля и тарифа |
| `PUT /api/dashboards/{id}/cards/{cardId}/attractions` | Сохранить список выбранных достопримечательностей |
| `POST /api/dashboards/{id}/cards/{cardId}/budget` | Запустить расчёт бюджета по текущему выбору |
| `PUT /api/dashboards/{id}/cards/{cardId}/vote` | Проголосовать или подтвердить голос. Тело с `cardVersion` |
| `DELETE /api/dashboards/{id}/cards/{cardId}/vote` | Снять свой голос |

</details>

Без токена доступны проверка состояния, общий справочник, регистрация и вход. Пароль должен содержать от 10 до 128 символов. При ошибках проверки JSON с описанием проблемы содержит `status`, а ошибки отдельных полей возвращаются в `errors`.

<details>
<summary>Создание и публикация карточки из PowerShell</summary>

```powershell
$api = 'http://127.0.0.1:5080/api'
$credentials = @{ email = 'student@example.test'; password = 'local-example-password' }
$session = Invoke-RestMethod "$api/auth/register" -Method Post -ContentType 'application/json' -Body ($credentials | ConvertTo-Json)
$auth = @{ Authorization = "Bearer $($session.accessToken)" }
$board = Invoke-RestMethod "$api/dashboards" -Method Post -Headers $auth -ContentType 'application/json' -Body '{"name":"Moscow trip"}'
$trip = @{
    destinationId = 'ru-moscow'
    startDate = '2027-06-10'
    endDate = '2027-06-15'
    travelers = 2
    budgetRub = 75000
    preferences = 'Museums and parks'
}
$cards = "$api/dashboards/$($board.id)/cards"
$card = Invoke-RestMethod $cards -Method Post -Headers $auth -ContentType 'application/json' -Body ($trip | ConvertTo-Json)
Invoke-RestMethod "$cards/$($card.id)/publish" -Method Post -Headers $auth
```

</details>

После редактирования опубликованной карточки предыдущий голос продолжает учитываться в `voteCount`. У проголосовавшего участника `myVoteNeedsReview` становится `true`. Чтобы подтвердить голос, клиент передаёт актуальное значение `version` карточки в поле `cardVersion`. При попытке проголосовать за старую версию сервер возвращает `409`.

Аккаунты, сессии, дашборды, участники, карточки, голоса и задачи Python хранятся в PostgreSQL. Снимки запросов Python, варианты, выбор и смета сохраняются в колонках `jsonb`. Сессия действует 12 часов или до выхода, в базе хранится хеш токена. Для запросов с другого origin добавьте его через `Cors__Origins__0`, например `http://localhost:5173`.

Для публикации достаточно валидных параметров поездки. Подбор и смету можно заполнить до или после публикации.

## Удаление дашбордов и карточек

Оба запроса `DELETE` выполняются без тела и при успехе возвращают `204 No Content`. Удаление окончательное. Вместе с карточкой удаляются её голоса. При удалении дашборда удаляются все карточки (включая чужие и черновики) с голосами, записи об участии и приглашение.

Запрос без действующей сессии получает `401`. Участник, пытающийся удалить дашборд или видимую карточку без нужных прав, получает `403`. Ответ `404` означает, что ресурс отсутствует или скрыт от пользователя. Этот же код возвращается при повторном удалении уже удалённого ресурса.

## Когда цена известна?

<a href="src/PlanningModels.cs"><img align="right" src="../docs/art/cards/admission-ru.svg" width="350" alt="Два личных билета и начальная цена для всей группы"></a>

[PlanningBudget](src/PlanningModels.cs) читает выбор из сохранённого запроса. Два личных билета по 650 ₽ добавляют **1 300 ₽**. Экскурсия от 2 100 ₽ за группу учитывается один раз. Для посещений нужно **минимум 3 400 ₽**.

Обе цены заполнены. Если проживание учтено, `complete` может быть равно `true`. Цена «от» всё равно включает `isLowerBound` и скрывает остаток. При неизвестной цене билета ещё и `complete` станет `false`. [Модель карточки](src/Storage.cs).

<br clear="both">

## Подбор и смета

Для поиска новых городов укажите `GEOAPIFY_API_KEY` в `Backend/.env` или окружении. Общий справочник доступен и без ключа. Если поиск недоступен, маршрут подсказок возвращает совпадения из общего справочника или `503`, когда совпадений нет. Backend сохраняет подсказки с постоянными идентификаторами, а карточка хранит снимок выбранного направления в поле `destination`. Старые карточки Москвы читаются по `destinationId`. [Документация Geoapify](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/)

Маршруты относятся к карточке (`{card} = /api/dashboards/{dashboardId}/cards/{cardId}`). Автор запускает подбор и смету и меняет выбор. Маршруты ниже описывают интерфейс C# для React. Состояние соединения с Python описано отдельно. Чтение карточки использует общие правила видимости. [Сценарии](../docs/SCENARIOS.md) · [JSON-схемы](../docs/BACKEND-HANDOFF.md)

| Запрос | Тело и результат |
|---|---|
| `POST {card}/generation` | `{"target":"all"}` запускает поиск обоих типов. Для отдельного типа используется `hotels` или `attractions` и необязательное `refinement`. Для поиска отеля можно указать желаемую сумму `targetHotelTotalRub`. Для замены посещения можно передать `replaceAttractionId` с ID выбранного варианта. |
| `PUT {card}/hotel` | `{"hotelId":"<UUID варианта>"}` выбирает сохранённый вариант со снимком тарифа. `{"hotelId":null}` снимает выбор. |
| `PUT {card}/attractions` | `{"attractionIds":["<UUID варианта>"]}` заменяет список. Пустой список снимает выбор. |
| `POST {card}/budget` | Без тела. Backend берёт параметры, выбранные объекты, цены и включённые услуги из хранилища. |
| `GET {card}` | Возвращает `recommendations`, `selection` и `budget` вместе с существующими полями карточки. |

Запуск подбора и сметы возвращает `202` с расширенной карточкой после подтверждения Python. Изменение выбора возвращает `200` с той же структурой. Для сохранения выбора используются ID из `recommendations.*.items[].id`. Стабильный `candidate.objectId` используется при обмене с Python.

Клиент опрашивает `GET {card}`, пока нужные статусы равны `pending`. Догенерация добавляет новый пакет к предыдущим вариантам. Уточнения накапливаются отдельно для отелей и мест до изменения города, дат или состава группы. `hasMore` равен `null` во время поиска. При сбое сохраняется прежняя выдача, а причина доступна в `recommendations.*.error`. По умолчанию запрашивается до трёх отелей и четырёх мест. Если есть полная смета, лимит определяется по доступному остатку с учётом стоимости заменяемого варианта.

При изменении параметров или выбора версия карточки увеличивается, прежняя смета получает `stale`, а backend завершает старые попытки. Сохранение нового выбора ставит смету в очередь автоматически, если все оставшиеся варианты актуальны и Python настроен. После изменения параметров можно запустить смету вручную. При смене направления, дат или состава группы ранее выбранные варианты остаются видны с `needsReview: true`. Для новой сметы их надо обновить из новой выдачи или снять выбор.

### Связь с Python

Укажите выпущенный в кабинете ключ в `Backend/.env` как `API_TRIPFLOW=<ключ>`. При запуске из каталога `Backend/` его подхватывают `dotnet run` и Docker Compose. При необходимости ключ можно передать через переменную окружения `PythonApi__ApiKey`, которая имеет приоритет. [Инструкция по кабинету](../docs/PORTAL.md)

Backend по умолчанию использует `https://tripflow-api-x1p5.onrender.com`. Адрес можно переопределить через `PythonApi__BaseUrl`. При запуске в режиме `Development` подходит локальный Python, например `http://127.0.0.1:8000`. При отсутствии ключа явный запуск задач возвращает `503`. Новые задачи передают объект `trip.destination` с городом, страной и координатами. Backend продолжает читать сохранённые задачи с `trip.destinationId`. [Контракт Python](../docs/BACKEND-HANDOFF.md)

Backend создаёт отдельный `taskId` для каждой категории подбора и сметы. После `202 Accepted` фоновая служба читает `Location` с тем же `X-API-Key`, учитывает `Retry-After` и применяет `result` к актуальной версии карточки. Статусы читаются через `GET {card}`. При запуске обеих категорий ответ C# возвращает `202`, если Python принял хотя бы одну. Состояние каждой видно в её списке.

При временном сбое C# повторяет POST с сохранённым ID и телом либо продолжает GET. При перезапуске C# возобновляет незавершённые задачи. Для задач, сохранённых старым клиентом, C# пробует прочитать результат по ID. Если на Python такой задачи нет, можно запустить новую. По истечении срока попытка получает `failed` с кодом `TASK_TIMEOUT`. Срок по умолчанию 300 секунд, настройка `PythonApi__TaskTimeoutSeconds`.

C# добавляет стоимость отеля и известных посещений к расходам Python. Смета содержит итог и округлённую вверх сумму на человека. При ночёвке без выбранного отеля, неизвестной цене или цене «от» итог помечается как нижняя граница, `remainingRub` возвращается как `null`.

## Что происходит после перезапуска

<a href="src/PythonTaskWorker.cs"><img align="left" src="../docs/art/cards/retry-ru.svg" width="350" alt="Опрос принятой задачи по сохранённому адресу"></a>

Закрытие вкладки прерывает ожидание браузера. [Фоновая служба](src/PythonTaskWorker.cs) продолжает работу до остановки сервера или истечения срока задачи. Внутри процесса параллельные обращения к одному ID используют общую попытку.

[Восстановление после сбоя БД](https://github.com/AndZas/TripFlow/commit/b632c16ea5ccf5935dadc28d58345d3efe8f91d5) решает другую проблему. При временной недоступности PostgreSQL служба делает паузу и перечитывает незавершённые задачи. После прерванной записи она сверяет версию и ID перед применением ответа. Первоначальный срок ожидания сохраняется.

<br clear="both">

## Интеграционная проверка

Запустите сборку и проверку из корня репозитория.

```powershell
dotnet build Backend/src/TripFlow.Backend.csproj
node --test Backend/tests/planning.test.mjs
```

Нужны Node.js и запущенный Docker. Тест сам поднимает отдельную PostgreSQL и использует локальные подмены Geoapify и Python. Он проверяет права доступа, сохранение города, опрос после перезапуска, повтор с прежним ID, частичный результат, пересчёт и работу с историческим снимком задачи.

---

<div align="center">

[Карта проекта](../README.ru.md#как-связаны-сервисы) · [Документация](../docs/README.ru.md)

<a href="../Frontend/README.ru.md"><img width="116" src="../docs/art/tag-frontend.svg" alt="React"></a> <a href="../API/README.ru.md"><img width="116" src="../docs/art/tag-python.svg" alt="FastAPI"></a> <a href="../MCP/README.ru.md"><img width="116" src="../docs/art/tag-agent.svg" alt="MCP"></a> <a href="../data/README.ru.md"><img width="116" src="../docs/art/tag-data.svg" alt="JSON"></a>

</div>
