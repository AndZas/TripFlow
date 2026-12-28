<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [Live portal](https://tripflow-api-x1p5.onrender.com/portal) · [OpenAPI](https://tripflow-api-x1p5.onrender.com/openapi.json) · [Contract](../docs/CONTRACT.md)

<a href="https://andzas.github.io/TripFlow/api/"><img width="100%" src="../docs/art/headers/api.svg" alt="TripFlow API"></a>

**Find a room, check its price and estimate the rest of the trip.**

<a href="https://andzas.github.io/TripFlow/api/"><img width="186" src="../docs/art/portal.svg" alt="Explore the API"></a> &nbsp; <a href="https://andzas.github.io/TripFlow/api/#console"><img width="186" src="../docs/art/console.svg" alt="JSON console"></a> &nbsp; <a href="https://tripflow-api-x1p5.onrender.com/docs"><img width="186" src="../docs/art/swagger.svg" alt="Swagger UI"></a>

[![Checks](https://github.com/AndZas/TripFlow/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/AndZas/TripFlow/actions/workflows/checks.yml) [![Pages](https://github.com/AndZas/TripFlow/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/AndZas/TripFlow/actions/workflows/pages.yml) [![FastAPI](https://img.shields.io/badge/FastAPI-1.3.0-3154cb)](src/tripflow_api/main.py) [![Python](https://img.shields.io/badge/Python-3.13-12685b)](requirements.txt) [![MIT](https://img.shields.io/badge/license-MIT-22594a)](../LICENSE)

[Try it](#browser-demo) · [Retries](#why-a-retry-is-safe) · [Search](#search-and-evidence) · [HTTP](#task-lifecycle) · [Python](#python-client) · [Setup](#local-setup) · [Metrics](#metrics) · [Tests](#tests) · [Release](#release) · [Gallery](#portal-gallery)

</div>

## Browser demo

<a href="https://andzas.github.io/TripFlow/api/#console"><img align="right" src="../docs/art/cards/console-card.svg" width="365" alt="Excerpt from a completed budget task"></a>

1. [Open the portal](https://andzas.github.io/TripFlow/api/) and sign in with any sample email. Leave the password blank. Open the builder (**Конструктор**), choose Moscow from the suggestions and click **Подобрать отели и места**. Select the Boulevard House hotel and a museum, then calculate the daily expenses.
2. Expand the JSON panel and open the request in the console. Change `budgetRub`, send POST and check GET. If the task is `pending`, retry in two seconds.
3. Edit the budget again and reuse the ID. Expect `409`. Generate a fresh ID to start a new task. Find it in the task log.

<br clear="both">

The [browser simulator](src/pages/README.md) runs the Russian portal UI with a local city index, keyword rules and sample prices. Its keys, users and task history belong to the current tab. The [live service](https://tripflow-api-x1p5.onrender.com/portal) uses FastAPI, Pydantic, HTTPX and SQLite or PostgreSQL. It may sleep between requests. [Check service health](https://tripflow-api-x1p5.onrender.com/health).

## Why a retry is safe

<a href="src/tripflow_api/tasks.py"><picture><source media="(max-width: 640px)" srcset="../docs/art/flows/route-api-mobile.svg"><img width="100%" src="../docs/art/flows/route-api.svg" alt="Validate a request, identify its owner and task, run the correct handler and read the result"></picture></a>

The hotel request reached the server, but the client lost the response. Should it start over? Follow `moscow-hotels-001` from the [request example](#hotel-request).

1. **Validate.** FastAPI parses the body with Pydantic. [accept_task](src/tripflow_api/main.py) passes the authenticated client, operation and validated request to the store.
2. **Claim the ID.** [TaskStore.accept](src/tripflow_api/tasks.py) inserts the normalized payload under `(client_id, task_id)` in a transaction. If the ID already exists for that client, it compares both the operation and the payload.
3. **Dispatch once.** Only a new row schedules a background run from that POST. `TaskStore.run` reads the stored handler version and routes the job to `run_hotels`, `run_attractions` or `run_budget`. [Metrics](src/tripflow_api/portal_metrics.py) follow the same task.
4. **Read back.** Follow `Location` with the same account. While the result is null, wait for `Retry-After`. Once the outer status is `completed`, inspect the requested category or budget to see whether it succeeded.

| Try this in the [console](https://andzas.github.io/TripFlow/api/#console) | Expected response |
|---|---|
| Resend the same operation, ID and payload | `202` and the same task location. Read the existing result. |
| Change `trip.budgetRub` and reuse the ID | `409 TASK_ID_CONFLICT`. The original task stays intact. |
| Give the edited request a fresh ID | A separate task with its own status. Eligible search data can still come from cache. |

[Ownership and restart tests](tests/test_polling.py) · [Cache tests](tests/test_search_optimization.py) · [C# result checks](../Backend/README.md#can-a-slow-reply-change-a-newer-plan)

## Search and evidence

<sub>Illustrations and worked examples use $1 = 100 RUB for readability. JSON, screenshots and API fields retain whole rubles.</sub>

### From a sentence to a filter

<a href="src/tripflow_api/preferences.py"><img align="left" src="../docs/art/cards/filter.svg" width="365" alt="A preference tied to its source phrase"></a>

“We need a room near the metro and want to visit museums.” The [parser](src/tripflow_api/preferences.py) separates lodging from activities and attaches the original quote to each condition.

[Numeric checks](src/tripflow_api/preference_numbers.py) catch mistakes such as interpreting a nightly price as a trip total. A failed check allows one more attempt. The two searches can share a [preference analysis](src/tripflow_api/preference_model.py) within an account.

<br clear="both">

### What counts as a hotel price?

<a href="../docs/images/api/results.png"><img align="right" src="../docs/art/cards/rate.svg" width="365" alt="Group cost compared with the target and ceiling"></a>

Two travelers staying three nights need six room-nights under TripFlow’s one-room-per-person rule. At $42.20 per night the quote is **$253.20**.

A target of $240 affects ranking. A hard ceiling of $250 would exclude this offer. The example below allows up to $320.

A discount or a hostel bed is insufficient evidence for a private room. The service checks location, room type, rate and dates. Verify availability directly before booking.

<br clear="both">

[Search](src/tripflow_api/hotels.py) · [Evidence](src/tripflow_api/hotel_evidence.py) · [Time limits](src/tripflow_api/hotel_timing.py) · [Comparable rates](src/tripflow_api/hotel_market.py)

### How much will a visit cost?

The [places pipeline](src/tripflow_api/attractions.py) combines [web search](src/tripflow_api/attraction_web.py) and a Geoapify fallback. Each item carries a source. An address, coordinates, image or price may be missing.

| Quote | Cost for two |
|---|---|
| `650` with `person_admission` | $13 |
| `2100` with `group_admission` and `isFromPrice: true` | At least $21 |
| `amountRub: 0` | Confirmed free entry |
| `price: null` | Unknown. The trip total is a lower bound. |

A zero ceiling admits confirmed free places only. A positive ceiling can include an unknown ticket price. [Ticket schema](../docs/BACKEND-HANDOFF.md#admissionpricequote) · [Place detail](../docs/images/api/places.png)

## Who owns a running hotel search?

<a href="src/tripflow_api/tasks.py"><img align="left" src="../docs/art/cards/lease.svg" width="350" alt="An 18-second lease renews every six seconds"></a>

[Hotel search](https://github.com/AndZas/TripFlow/commit/5972a44f31ca4d388f719605eda69aaaeb312b04) can outlive an HTTP connection. [TaskStore](src/tripflow_api/tasks.py) claims one of **three** database slots and marks the task with the same temporary token. It renews both records every six seconds. Only the current holder can write a result.

If a process stops, the lease expires after 18 seconds without renewal. [Recovery](src/tripflow_api/main.py) scans every two seconds for eligible work. Another worker can continue within the original [58-second time limit](src/tripflow_api/hotel_tools.py). Restarting the process does not reset that clock.

<br clear="both">

## Developer portal

The [portal](https://tripflow-api-x1p5.onrender.com/portal) has its own integration accounts. One account can handle tasks for many travelers in the C# app.

1. Request access, enter an email and a 12–128 character password, then sign in after approval. A local owner can sign in directly.
2. Load the sample in the builder. Choose a city from the suggestions and set dates, party size and group budget.
3. Use the search settings to set counts, a lodging target and an admission ceiling. Start both searches to run them independently.
4. Select or skip lodging, mark places and calculate the estimate. The builder also supports an estimate before any selections.
5. Inspect the JSON panel and find the task ID in the task log.

The builder uses a session. For an external client, issue a key from the access key panel. Copy the full key once and store it on your server. Reissuing invalidates the previous key. [Roles and access](../docs/PORTAL.md#заявки-и-роли) · [Storage](src/tripflow_api/portal_store.py)

## Expense estimate

<a href="../docs/images/api/budget.png"><img align="right" src="../docs/art/cards/breakdown.svg" width="365" alt="$505.66 in additional expenses"></a>

Two people spend May 10–13 in Moscow. The stay lasts **three nights**. Daily costs cover **four days**. A group budget of $960.01 gives a 10% reserve of **$96.01**, rounded up to the next whole ruble.

The four expense fields total **$505.66**. C# adds lodging at $253.20 and any known tickets once. With two unpriced visits the known minimum is **$758.86**. Expect `isLowerBound: true` and `remainingRub: null`.

<br clear="both">

Confirmed breakfast affects food costs from the day after check-in. DeepSeek proposes spending patterns and [Python](src/tripflow_api/budget.py) checks rates and calculates amounts. Missing required evidence produces `failed` and `expenses: null`. [Budget request](../docs/BACKEND-HANDOFF.md#3-запрос-бюджета-после-выбора) · [Response](../docs/BACKEND-HANDOFF.md#4-итоговый-результат-бюджета)

## Task lifecycle

<a href="../docs/BACKEND-HANDOFF.md"><img align="left" src="../docs/art/cards/request.svg" width="365" alt="Submit a search, then poll its task"></a>

Use `X-API-Key` for all three routes. Persist each ID and request body before sending. Start a separate task for each category, then a third task after selection.

- `POST /v1/recommendations` accepts one target.
- `POST /v1/budget` accepts a trip and selected items.
- `GET /v1/tasks/{taskId}` reads the task under the same account.

<br clear="both">

### Hotel request

Send this body to `POST /v1/recommendations`. Use current dates and a unique ID. Both `refinement` and `excludedObjectIds` are required even on the first request.

<details>
<summary>Sample hotel request</summary>

```json
{
  "taskId": "moscow-hotels-001",
  "trip": {
    "destination": {
      "city": "Москва", "countryCode": "RU",
      "latitude": 55.75204, "longitude": 37.61781
    },
    "startDate": "2027-05-10", "endDate": "2027-05-13",
    "travelers": 2, "budgetRub": 96001,
    "preferences": "Отель рядом с метро, музеи и прогулки"
  },
  "targets": "hotels",
  "count": 3,
  "targetHotelTotalRub": 24000,
  "maxTotalRub": 32000,
  "refinement": null,
  "excludedObjectIds": []
}
```

</details>

The server saves the task. Follow the relative `Location` on the same origin after the interval in seconds.

```http
HTTP/1.1 202 Accepted
Location: /v1/tasks/moscow-hotels-001
Retry-After: 2
Content-Type: application/json

{"taskId":"moscow-hotels-001","status":"accepted"}
```

A GET can return a pending task.

```json
{"taskId":"moscow-hotels-001","status":"pending","result":null}
```

When `completed`, read `result.results.hotels`. Keep available items on `partial`. For places use another ID, change `targets` to `attractions`, remove `targetHotelTotalRub` and set an appropriate per-visit ceiling for the group.

[Full response](../docs/BACKEND-HANDOFF.md#2-итоговый-результат-подбора) · [Selection payload](../docs/BACKEND-HANDOFF.md#3-запрос-бюджета-после-выбора)

### Completed budget

Copy `trip` to `POST /v1/budget` and pass each selected `objectId` and `price`. Poll the new task to receive the four amounts.

<details>
<summary>Completed estimate in JSON</summary>

```json
{
  "taskId": "moscow-budget-001",
  "status": "completed",
  "result": {
    "taskId": "moscow-budget-001",
    "event": "budget.finished",
    "status": "succeeded",
    "expenses": {
      "foodTotalRub": 34694,
      "localTransportTotalRub": 1271,
      "otherExpensesTotalRub": 5000,
      "reserveTotalRub": 9601
    }
  }
}
```

</details>

The outer status tells you when to read the result. Check the inner status to see whether the estimate succeeded. On failure record `result.error` and keep the total unknown.

### Retries and cache

| Situation | Next step |
|---|---|
| Lost POST response | Retry the same ID with the same operation and normalized body. Expect `202`. |
| New budget with an old ID | Expect `409 TASK_ID_CONFLICT`. Keep the original task and use a new ID. |
| Process restarted | Resume GET at the stored path. [TaskStore](src/tripflow_api/tasks.py) recovers unfinished work. |
| Need more options | Send a new ID, the full refinement and all previously shown IDs in this category. |
| Measuring reuse | Repeat the same inputs with a new ID in the same account. Polling the original ID reads its saved result. |

Profile B can reuse complete hotel batches for 30 minutes and some incomplete ones for two minutes. Successful nonempty place searches and completed estimates use a 30-minute window. Verified city rates can last six hours. [Cache policy](../docs/EXTERNAL_APIS.md#когда-используется-кэш) · [Tests](tests/test_search_optimization.py)

## Compare a retry with a cache hit

<a href="tests/test_polling.py"><img align="right" src="../docs/art/cards/scope.svg" width="350" alt="The same payload returns 202 while a changed budget conflicts"></a>

A second POST with the same ID tests **identity**. There is only one stored task. Changing the budget under that ID conflicts before the service starts another search.

To test **reuse**, send two IDs with matching inputs under one account. Inspect the task log for reused work. A fast GET alone proves little. [Persistent place results](https://github.com/AndZas/TripFlow/commit/d1e3d2847f3423d8b8f2357c16f648a6ecbd4c20) can survive a restart, while [the cache tests](tests/test_search_optimization.py) cover when reuse is allowed.

<br clear="both">

## Swagger walkthrough

Opening the schema is free of provider calls. Executing a real search or estimate can consume quota. Use the [simulator](https://andzas.github.io/TripFlow/api/#console) to practice without keys.

1. Issue a key on the same server. Open [Swagger](https://tripflow-api-x1p5.onrender.com/docs) and use **Authorize** with the raw key, without `Bearer`.
2. Expand [POST recommendations](https://tripflow-api-x1p5.onrender.com/docs#/default/create_recommendations_v1_recommendations_post), choose an example, click **Try it out**, change the ID and dates, then **Execute**.
3. Copy the accepted ID and run [GET task](https://tripflow-api-x1p5.onrender.com/docs#/default/task_status_v1_tasks__taskId__get). Respect `Retry-After` while pending.
4. Read `result.results.hotels.items` or `result.results.attractions.items`. With `succeeded` an empty list is valid. With `failed` inspect the category error. For `hasMore`, `true` means another candidate exists, `false` means exhausted and `null` means unknown.
5. Send [POST budget](https://tripflow-api-x1p5.onrender.com/docs#/default/create_budget_v1_budget_post) with a fresh ID. For an empty selection use `selectedHotel: null` and `selectedAttractions: []`. Poll again.

## Python client

Use Python 3.13 and [HTTPX](requirements.txt). Set `TRIPFLOW_API_KEY` in the client environment. For local testing, set `TRIPFLOW_BASE_URL=http://127.0.0.1:8000` and issue a key locally.

<details>
<summary>Python client with polling and a timeout</summary>

~~~python
import os
import time
from uuid import uuid4

import httpx

body = {
    "taskId": str(uuid4()),
    "trip": {
        "destination": {
            "city": "Киото", "countryCode": "JP",
            "latitude": 35.01, "longitude": 135.77,
        },
        "startDate": "2027-06-10", "endDate": "2027-06-13",
        "travelers": 2, "budgetRub": 85000, "preferences": "Музеи и парки",
    },
    "targets": "attractions", "count": 2, "maxTotalRub": None,
    "refinement": None, "excludedObjectIds": [],
}

with httpx.Client(
    base_url=os.getenv("TRIPFLOW_BASE_URL", "https://tripflow-api-x1p5.onrender.com"),
    headers={"X-API-Key": os.environ["TRIPFLOW_API_KEY"]},
    timeout=90,
) as client:
    print("taskId", body["taskId"])
    reply = client.post("/v1/recommendations", json=body)
    reply.raise_for_status()
    path = reply.headers["Location"]
    for _ in range(90):
        time.sleep(int(reply.headers.get("Retry-After", "2")))
        reply = client.get(path)
        reply.raise_for_status()
        task = reply.json()
        if task["status"] == "completed":
            batch = task["result"]["results"][body["targets"]]
            print(batch["status"], batch.get("error"))
            for item in batch["items"]:
                print(item["name"], item["price"])
            break
    else:
        print("Keep polling at", path)
~~~

</details>

Restarting this snippet creates a fresh ID. The [C# client](../Backend/README.md#python-integration) persists each ID with the card version and applies a result once. [Sequence diagram](../docs/BACKEND-HANDOFF.md#сценарий-от-черновика-до-сметы)

## Where the task lives

<a href="src/tripflow_api/database.py"><img align="left" src="../docs/art/cards/api-store.svg" width="350" alt="SQLite locally or PostgreSQL on Render, keyed by client and task"></a>

The [database adapter](src/tripflow_api/database.py) lets the same task store run on a laptop and on a hosted instance. Without `DATABASE_URL` the local service uses `.state/tasks.sqlite3`. On Render, [startup](src/tripflow_api/main.py) requires a persistent PostgreSQL connection.

The Python store owns provider work, diagnostics and portal accounts. The [application database](../Backend/src/PostgresStore.cs) owns people, boards and votes. A portal key identifies an integration account. It cannot grant membership on a board.

<br clear="both">

## Local setup

Run from the repository root in PowerShell, then edit `API/.env`. The first step preserves an existing file.

~~~powershell
Set-Location API
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
~~~

| Setting | Purpose |
|---|---|
| `TRIPFLOW_PORTAL_ADMIN_EMAIL` and `TRIPFLOW_PORTAL_ADMIN_PASSWORD` | Bootstrap the owner on an empty database. Both can be removed after the first login. |
| `DEEPSEEK_API_KEY` | Preference parsing, search, reading sources and spending estimates |
| `GEOAPIFY_API_KEY` | Geocoding and suggestions beyond the starter cities |
| `DATABASE_URL` | PostgreSQL connection. Leave empty for SQLite in Compose volume `api-state`. Required on Render. |
| `HOTEL_SEARCH_PROFILE` | Defaults to `B`. Use `A` for comparisons. |
| `HOTEL_ENRICHMENT` | Defaults to `on`. Use `off` for diagnostics. |
| `TRIPFLOW_API_PORT` | Local port, default `8000`. Render supplies `PORT`. |

~~~powershell
docker compose up -d --build
docker compose ps
Invoke-RestMethod http://127.0.0.1:8000/health
~~~

Wait for `healthy`. Open the [portal](http://127.0.0.1:8000/portal), [Swagger](http://127.0.0.1:8000/docs) or [schema](http://127.0.0.1:8000/openapi.json). Apply environment changes with `docker compose up -d --force-recreate api`. Use `docker compose down` to stop while keeping the volume.

To run without Docker, install the [dependencies](requirements.txt) in a virtual environment. From `API/` run `python -m uvicorn src.tripflow_api.main:app --host 127.0.0.1 --port 8000`. Export settings in your shell first. This command does not load `.env` automatically.

## Metrics

<a href="../docs/images/api/events.png"><img align="right" src="../docs/art/cards/metrics.svg" width="365" alt="Three places returned with six of twelve fields populated"></a>

The sample search returned **3 of 3** places. Two include an address, coordinates and a photo. None has a price. That gives **6 of 12 fields** and 50% coverage, even though the count reached 100%.

Filter anomalies by city and operation, then match the ID in the task log. The chart counts HTTP requests, including polls. The table counts finished tasks. Compare fresh and cached durations using different IDs.

<br clear="both">

[Metrics guide](../docs/PORTAL.md#метрики-и-отклонения) · [Implementation](src/tripflow_api/portal_metrics.py) · [Task log](../docs/images/api/tasks.png)

### Troubleshooting

| Symptom | Check |
|---|---|
| Cold start | Wait for [health](https://tripflow-api-x1p5.onrender.com/health), then test providers separately. |
| `401` or `404` | Verify instance, active account key and task ID. Other accounts cannot read your tasks. |
| `409` | Use a fresh ID when changing the operation or payload. |
| `422` | Inspect error fields, required nullable keys, dates and coordinates against [OpenAPI](https://tripflow-api-x1p5.onrender.com/openapi.json). |
| Few results | Check filters, sources and partial batches in the portal. |
| Completed without expenses | Inspect `result.error`, provider access and available rates. |

## Tests

From `API/` in PowerShell, run the suite against temporary SQLite and mocked providers.

~~~powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
~~~

For PostgreSQL, supply `TRIPFLOW_TEST_DATABASE_URL` for a separate database with schema creation rights. Run `python -m unittest discover -s tests -p test_polling.py -v` for an isolated HTTP integration test.

[Polling and access](tests/test_polling.py) · [Preferences](tests/test_preferences.py) · [Hotel prices](tests/test_hotels.py) · [Cache](tests/test_search_optimization.py) · [Planning regressions](tests/test_planning_regressions.py)

## Render

The [Dockerfile](Dockerfile) needs the repository root as its build context to include [shared cities](../data/destinations.json). Set branch `deploy/api`, Docker runtime, empty root directory, Dockerfile path `API/Dockerfile`, build context `.` and health path `/health`. Use the internal PostgreSQL URL as `DATABASE_URL`. Set provider keys and first-owner credentials in the service environment.

## Release

1. Check `git status -sb` and `git fetch origin`. Compare the tested main commit with [deploy/api](https://github.com/AndZas/TripFlow/tree/deploy/api). Match [main.py](src/tripflow_api/main.py) to OpenAPI.
2. For an approved release, update the local release branch to its remote tip, merge the tested commit and verify the resulting tree before pushing.
3. A push may trigger deployment. For preparation only, see [Render’s skip mechanism](https://render.com/docs/deploys#skipping-an-auto-deploy). Documentation can stay on `main`.
4. For manual deployment, check the SHA, deploy the latest commit, wait for **Live** and verify health, version, one search, one estimate and the portal log.

## Research and implementation

The [catalog survey](https://github.com/AndZas/TripFlow/blob/89244c13318d0f052bc3e05c5d1bf0cfbe0eefad/API/docs/research/data-source-survey/README.md) found coordinates and addresses for 100 Geoapify entries, websites for 27 and photos for three. None supplied numeric room rates or availability. This is why the service verifies location and prices independently. The [DeepSeek trial](https://github.com/AndZas/TripFlow/blob/89244c13318d0f052bc3e05c5d1bf0cfbe0eefad/API/docs/research/deepseek-web-trip/report.md) compares search limits and actual usage across two runs.

Detailed technical notes are in Russian. [Architecture](../docs/ARCHITECTURE.md) · [Contract](../docs/CONTRACT.md) · [Examples](../docs/BACKEND-HANDOFF.md) · [Scenarios](../docs/SCENARIOS.md) · [Provider limits](../docs/EXTERNAL_APIS.md) · [Research](../docs/history.md)

## Portal gallery

Open an individual capture from the test environment. Prices and counters are illustrative. TripFlow does not book rooms or tickets.

- **Access**　[Sign in](../docs/images/api/login.png) · [Account](../docs/images/api/access.png) · [Keys](../docs/images/api/keys.png)
- **Builder**　[Trip](../docs/images/api/example.png) · [Filters](../docs/images/api/builder.png) · [Mobile](../docs/images/api/mobile.png) · [Hotels](../docs/images/api/results.png) · [Places](../docs/images/api/places.png) · [Budget](../docs/images/api/budget.png)
- **Requests**　[Console](../docs/images/api/api-console.png) · [Swagger](../docs/images/api/swagger.png) · [POST](../docs/images/api/swagger-request.png)
- **Monitoring**　[Tasks](../docs/images/api/tasks.png) · [Metrics](../docs/images/api/metrics.png) · [Anomalies](../docs/images/api/events.png)

[↑ Back to demo](#browser-demo)

---

<div align="center">

[Code map](../README.md#code-map) · [Documentation](../docs/README.md)

<a href="../Frontend/README.md"><img width="116" src="../docs/art/tag-frontend.svg" alt="React"></a> <a href="../Backend/README.md"><img width="116" src="../docs/art/tag-dotnet.svg" alt="ASP.NET"></a> <a href="../MCP/README.md"><img width="116" src="../docs/art/tag-agent.svg" alt="MCP"></a> <a href="../data/README.md"><img width="116" src="../docs/art/tag-data.svg" alt="JSON"></a>

</div>
