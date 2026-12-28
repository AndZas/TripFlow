<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [Docker](#docker) · [Swagger](#swagger) · [Python](#python-integration) · [Tests](#integration-test)

<a href="../README.md"><img width="100%" src="../docs/art/headers/backend.svg" alt="TripFlow Backend"></a>

**Accounts, shared boards, votes and versioned trip estimates.**

</div>

<a href="https://andzas.github.io/TripFlow/demo/"><img align="right" src="../docs/art/cards/versions.svg" width="365" alt="Max confirms his existing vote after Anna changes hotels"></a>

The ASP.NET Core Minimal API stores accounts, memberships, cards and votes in PostgreSQL through EF Core. A worker resumes polling accepted Python tasks after a restart.

The author can publish before searching. When a card changes from version 3 to 4, votes on version 3 still count. `myVoteNeedsReview` prompts each voter to confirm or withdraw. A late estimate for version 3 cannot replace the version 4 estimate.

<br clear="both">

## Can a slow reply change a newer plan?

<a href="src/PythonIntegration.cs"><picture><source media="(max-width: 640px)" srcset="../docs/art/flows/route-backend-mobile.svg"><img width="100%" src="../docs/art/flows/route-backend.svg" alt="Check board access, persist a task, poll Python and match the version and task ID"></picture></a>

Imagine Anna saves a hotel on **v3** and changes the dates before the estimate arrives. Follow the write through the backend.

1. [Dashboards](src/Dashboards.cs) checks membership and authorship. Another traveler can vote on a published plan. Only Anna can save her hotel choice.
2. [CardPlanning](src/CardPlanning.cs) records the request, task ID, deadline and current version. [PostgresStore](src/PostgresStore.cs) persists them so a process restart can resume the same task.
3. [PythonTaskWorker](src/PythonTaskWorker.cs) checks for unfinished work once a second. The next attempt time determines which tasks are due. An accepted task uses GET on the returned `Location`. An unconfirmed submission can reuse the original POST and ID.
4. [PythonIntegration](src/PythonIntegration.cs) checks both the card version and the active task ID for the affected queue. Only a matching budget reaches [PlanningBudget.Calculate](src/PlanningModels.cs).

| When the reply arrives | What happens |
|---|---|
| v3, same budget task | Add daily expenses, the group hotel price and tickets. Round the per-person share up. |
| v3, a different task now owns the queue | Ignore the earlier result. A version match alone is insufficient. |
| v4 after a date change | Keep the v4 plan. Review the old selections and recalculate. |

**Try the vote separately.** Send `{"cardVersion":3}` to the vote endpoint after v4 is published. Expect `409`. Read the updated card and confirm with `{"cardVersion":4}` if you still like it. Confirming updates the existing vote without increasing the count. [Integration scenarios](tests/planning.test.mjs)

## Card lifecycle

| Responsibility | Code |
|---|---|
| Accounts and sessions | [Accounts.cs](src/Accounts.cs) |
| Membership, invitations, publishing and voting | [Dashboards.cs](src/Dashboards.cs) |
| Destinations | [DestinationSearch.cs](src/DestinationSearch.cs) |
| Selections and totals | [CardPlanning.cs](src/CardPlanning.cs) |
| Python requests and polling | [Integration](src/PythonIntegration.cs) · [Worker](src/PythonTaskWorker.cs) |
| PostgreSQL | [Store](src/PostgresStore.cs) · [Migrations](src/Migrations/) |

## How writes stay consistent

<a href="src/PostgresStore.cs"><img align="left" src="../docs/art/cards/writes.svg" width="350" alt="Repeatable reads and a transaction lock for writes"></a>

The [move to PostgreSQL](https://github.com/AndZas/TripFlow/commit/5df536ab136f84905dfac84df656ad2eabd82f3e) put card updates and background results in the same store. [PostgresStore](src/PostgresStore.cs) opens a fresh EF Core context per operation. Reads use `RepeatableRead` without tracking, so several queries see one snapshot.

Writes take the same transaction-level advisory lock. Only a **2xx** result saves and commits changes. This makes competing writes predictable, but even unrelated boards wait for one another. The worker performs the network call outside the write transaction.

[Program.cs](src/Program.cs) applies [migrations](src/Migrations/) on startup. They upgrade existing databases as well as creating new ones.

<br clear="both">

## Docker

Clone the entire repository for [shared data](../data/README.md). Start Docker Desktop with Linux containers. In `Backend/.env` set `TRIPFLOW_POSTGRES_PASSWORD` to a local password. From `Backend/` run the following.

```powershell
docker compose up --build -d
```

Compose runs the server in Development with [Swagger UI](http://127.0.0.1:5080/swagger) and PostgreSQL. The backend applies migrations on startup. Check `docker compose ps` and `docker compose logs backend` if [health](http://127.0.0.1:5080/api/health) fails. `docker compose down` preserves the `postgres-data` volume.

### .NET SDK

With .NET 10 SDK installed, start only PostgreSQL in Docker and run C# from `Backend/`.

```powershell
docker compose up -d --wait postgres
dotnet run --project .\src\TripFlow.Backend.csproj -- --urls http://127.0.0.1:5080 --environment Development
```

### PostgreSQL

```powershell
docker compose up -d --wait postgres
docker compose exec postgres psql -U tripflow -d tripflow -c "SELECT 1;"
```

The database and user are both `tripflow`. PostgreSQL 18 listens at `127.0.0.1:5433` on the host. Change `TRIPFLOW_POSTGRES_PORT` or use `ConnectionStrings__TripFlow` with the SDK to point to a separate database. Use `docker compose stop postgres` to pause the database. Deleting its volume destroys the data.

## Swagger

<a href="http://127.0.0.1:5080/swagger"><img align="right" width="350" src="../docs/art/cards/swagger-flow.svg" alt="Check health, sign in, verify the session and create a board"></a>

1. In [Swagger](http://127.0.0.1:5080/swagger) run `GET /api/health`. Expect `200` and `{"status":"ok"}`.
2. Use `POST /api/auth/register` with a test email and a 10–128 character password. Use `POST /api/auth/login` for an existing account.
3. Copy `accessToken` into **Authorize** without the `Bearer` prefix. Verify `GET /api/auth/me`.
4. Create a board with `POST /api/dashboards` and `{"name":"Moscow trip"}`. Read it with `GET /api/dashboards`.

<br clear="both">

Swagger writes to the app database. HTTP clients use `Content-Type: application/json` and `Authorization: Bearer <accessToken>`. Health, starter cities, registration and login are public. Board access requires ownership or membership. Field validation issues appear under `errors`. Sessions expire after 12 hours or logout. The database stores a token hash. For another frontend origin set `Cors__Origins__0`.

<details>
<summary>All 24 routes</summary>

| Method and path | Effect |
|---|---|
| `GET /api/health` | Check server and database health |
| `GET /api/destinations` | Read starter cities |
| `GET /api/destinations/search?q=Киото` | Search by city name while signed in. Save the selected ID as `trip.destinationId`. |
| `POST /api/auth/register` | Create an account and session with `email` and `password` |
| `POST /api/auth/login` | Sign in with email and password |
| `GET /api/auth/me` | Read your ID and email |
| `POST /api/auth/logout` | End your session |
| `GET /api/dashboards` | List your boards |
| `POST /api/dashboards` | Create with `name` and optional `description` |
| `GET /api/dashboards/{id}` | Read published cards and your own drafts |
| `DELETE /api/dashboards/{id}` | Delete the board and its contents as owner |
| `POST /api/dashboards/{id}/invite` | Replace the invitation token as owner |
| `POST /api/dashboards/join` | Join with `token` |
| `POST /api/dashboards/{id}/cards` | Create a private draft |
| `GET /api/dashboards/{id}/cards/{cardId}` | Read one visible card |
| `PUT /api/dashboards/{id}/cards/{cardId}` | Replace trip details as author |
| `DELETE /api/dashboards/{id}/cards/{cardId}` | Remove your own card |
| `POST /api/dashboards/{id}/cards/{cardId}/publish` | Publish your card |
| `POST /api/dashboards/{id}/cards/{cardId}/generation` | Request the first or next batch |
| `PUT /api/dashboards/{id}/cards/{cardId}/hotel` | Select a hotel and its rate |
| `PUT /api/dashboards/{id}/cards/{cardId}/attractions` | Replace the selected places |
| `POST /api/dashboards/{id}/cards/{cardId}/budget` | Recalculate the estimate |
| `PUT /api/dashboards/{id}/cards/{cardId}/vote` | Vote or confirm using `cardVersion` |
| `DELETE /api/dashboards/{id}/cards/{cardId}/vote` | Withdraw your vote |

</details>

### Try a second account

Use a fresh test account with the local Development instance. Run the script once, then join the board by invitation as a second traveler to test voting.

<details>
<summary>Create and publish a card from PowerShell</summary>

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

Confirm a vote with the current `version` as `cardVersion`. A stale version gets `409`. PostgreSQL stores Python request snapshots, results, selections and estimates in `jsonb` columns.

### Deletion

Both card and board DELETE calls take no body and return `204 No Content` on success. A card deletion removes its votes. Deleting a board permanently removes all cards including drafts, votes, memberships and invitations. An expired session gets `401`, insufficient privileges get `403` and hidden or missing resources get `404`.

## What counts as a known price?

<a href="src/PlanningModels.cs"><img align="right" src="../docs/art/cards/admission.svg" width="350" alt="Two individual tickets and one starting price for the group"></a>

[PlanningBudget](src/PlanningModels.cs) reads the selection from the saved request. Two individual tickets at $6.50 add **$13**. A group tour starting at $21 adds another $21 once. Together, admission costs **at least $34**. The illustration uses $1 = 100 RUB.

Both prices exist, so `complete` can be true with lodging accounted for. The starting price still sets `isLowerBound` and hides the balance. A missing ticket price also clears `complete`. [Check the response model](src/Storage.cs).

<br clear="both">

## Search and estimates

`GEOAPIFY_API_KEY` enables [city autocomplete](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/) beyond the starter list. On provider failure the server returns local matches or `503` when none match. It saves stable suggestion IDs and keeps a destination snapshot on the card. Older cards can still use `destinationId`.

For the following routes, `{card}` means `/api/dashboards/{dashboardId}/cards/{cardId}`. Only authors can change their cards.

| Route | Request |
|---|---|
| `POST {card}/generation` | `{"target":"all"}`, or `hotels` or `attractions` with optional `refinement`. Use `targetHotelTotalRub` for lodging and `replaceAttractionId` when replacing a visit. |
| `PUT {card}/hotel` | `{"hotelId":"<UUID>"}` or `{"hotelId":null}` to clear |
| `PUT {card}/attractions` | `{"attractionIds":["<UUID>"]}` or an empty list |
| `POST {card}/budget` | No body. Uses the stored selection, prices and included services. |
| `GET {card}` | Read `recommendations`, `selection` and `budget` until the requested operations finish. |

C# returns `202` after at least one requested task is accepted, and `200` after saving a selection. Use `recommendations.*.items[].id` in React. The Python boundary uses `candidate.objectId`.

Search requests default to three hotels and four places. Additional batches preserve earlier options. Refinements accumulate per category until city, dates or party size change. While searching, `hasMore` is `null`. A failed search preserves earlier choices and reports `recommendations.*.error`. A complete estimate limits the new search by available funds, including any price released by a replacement.

Changing trip details or selection increments the version and marks old estimates `stale`. Saving a current selection queues an estimate when Python is configured. After editing trip details, recalculate manually. Review or clear earlier choices flagged `needsReview` after changing city, dates or party size.

### Python integration

Set `API_TRIPFLOW` in `Backend/.env` to a key issued by the [portal](../API/README.md#developer-portal). `PythonApi__ApiKey` takes precedence. The default `PythonApi__BaseUrl` is `https://tripflow-api-x1p5.onrender.com`. Development also accepts `http://127.0.0.1:8000`. Explicit requests without a key return `503`.

Each search category and estimate has its own `taskId`. C# sends `trip.destination` with country, city and coordinates. After `202` it polls `Location` using the same `X-API-Key`, respects `Retry-After` and checks the card version. Lost responses use the saved POST body and ID or resume GET. A restart resumes outstanding tasks, including earlier requests using `destinationId`. If a legacy task is missing, start another. Timeout defaults to 300 seconds via `PythonApi__TaskTimeoutSeconds` and reports `TASK_TIMEOUT`.

C# adds lodging and admissions to Python’s expenses and rounds the per-person amount up. Missing overnight accommodation, unknown tickets or starting prices make the total a lower bound with `remainingRub: null`. [Request and response examples](../docs/BACKEND-HANDOFF.md)

## Recovering after a restart

<a href="src/PythonTaskWorker.cs"><img align="left" src="../docs/art/cards/retry.svg" width="350" alt="Resume an accepted job by its saved location"></a>

Closing a tab cancels the browser’s wait. [The worker](src/PythonTaskWorker.cs) continues until the service stops or the deadline expires. Within one process, calls for the same task share a running attempt.

[Database recovery](https://github.com/AndZas/TripFlow/commit/b632c16ea5ccf5935dadc28d58345d3efe8f91d5) covers a different failure. If PostgreSQL is temporarily unavailable, the worker backs off and scans persisted tasks again. After an interrupted write it checks the current version and task ID before accepting a result. The original deadline still applies.

<br clear="both">

## Integration test

Run from the root with Node.js, Docker and the .NET SDK. The test starts isolated PostgreSQL with local substitutes for Geoapify and Python. It covers authorization, saved cities, retries, restarts, partial batches, recalculation and historical snapshots.

```powershell
dotnet build Backend/src/TripFlow.Backend.csproj
node --test Backend/tests/planning.test.mjs
```

## Amvera

[amvera.yaml](../amvera.yaml) builds [Backend/Dockerfile](Dockerfile) from the repository root. React and C# share a domain on port 8080. Place the application and managed PostgreSQL in the same region. Use the internal database hostname and a public domain for the app. Set the database and username to `tripflow`.

| Setting | Value |
|---|---|
| `TRIPFLOW_POSTGRES_HOST` | Internal PostgreSQL hostname |
| `TRIPFLOW_POSTGRES_PORT` | `5432` |
| `TRIPFLOW_POSTGRES_PASSWORD` | Database password, stored as a secret |
| `API_TRIPFLOW` | Python API key, stored as a secret |
| `GEOAPIFY_API_KEY` | Optional city autocomplete secret |

Deploy the release branch from the repository root and check `/api/health` after migrations. [Deployment](https://docs.amvera.ru/applications/git/secondary-origin.html) · [Environment](https://docs.amvera.ru/applications/configuration/variables.html)

## Render

The [Blueprint](render.yaml) builds React and C# together and provisions PostgreSQL. Connect the repository, select the release branch and set the Blueprint path to `Backend/render.yaml`. Render supplies `TRIPFLOW_DATABASE_URL`. Configure `PythonApi__ApiKey` and `GEOAPIFY_API_KEY` on the server. Review [plan limits](https://render.com/docs/free) before provisioning, then verify `/api/health`. [Blueprint guide](https://render.com/docs/infrastructure-as-code)

---

<div align="center">

[Code map](../README.md#code-map) · [Documentation](../docs/README.md)

<a href="../Frontend/README.md"><img width="116" src="../docs/art/tag-frontend.svg" alt="React"></a> <a href="../API/README.md"><img width="116" src="../docs/art/tag-python.svg" alt="FastAPI"></a> <a href="../MCP/README.md"><img width="116" src="../docs/art/tag-agent.svg" alt="MCP"></a> <a href="../data/README.md"><img width="116" src="../docs/art/tag-data.svg" alt="JSON"></a>

</div>
