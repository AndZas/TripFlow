<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [Demo](#demo) · [Agent](#agent-setup) · [C#](#connect-to-c)

<a href="../README.md"><img width="100%" src="../docs/art/headers/mcp.svg" alt="TripFlow MCP"></a>

**Give an agent the tools to build a draft and check the cost.**

</div>

The agent discovers methods with `search` and calls them with `execute`. Open the resulting trip on the regular dashboard. When the [Amvera instance](../docs/TEACHER.md) is available, `--live` uses the published backend and a session stored in the home directory. The Python key stays on the server.

## From a prompt to a private draft

<a href="src/server.ts"><picture><source media="(max-width: 640px)" srcset="../docs/art/flows/route-mcp-mobile.svg"><img width="100%" src="../docs/art/flows/route-mcp.svg" alt="An agent discovers methods, runs JavaScript in QuickJS and saves a private trip draft"></picture></a>

1. **Discover.** The client connects over stdio. [search](src/server.ts) filters the available signatures. Try `{"query":"select"}` to find the two selection methods without changing a trip.
2. **Execute.** [The worker](src/worker.ts) runs the supplied async function in QuickJS. The host looks up each method, validates arguments against [its schema](src/tripflow.ts) and makes the HTTP request. The script receives JSON.
3. **Keep the IDs.** Use the board ID and the new card ID for every subsequent call. `waitForResults` reads hotels, places and the budget for up to 12 seconds by default, or 20 seconds if requested. If any are still pending, wait again on that card.
4. **Review.** [demo.mjs](src/demo.mjs) filters out stale and unpriced rooms, sorts the rest by group price and saves the first two places. It leaves publication to the author.

### Check the example by hand

<a href="src/demo.mjs"><img align="right" src="../docs/art/cards/agent-card.svg" width="365" alt="July 10–15, three guests, $771 total and $429 left"></a>

Three travelers need **15 room-nights** and **18 traveler-days**. At the [demo rates](../Frontend/src/mock/card.ts), lodging costs $352.50. Museum tickets add $19.50 and the park is free.

Meals and transit add $279. With a $120 reserve the group spends **$771** of **$1,200**. We use $1 = 100 RUB here. The script returns `totalRub: 77100` and `remainingRub: 42900`.

<br clear="both">

## Demo

Use Node.js 24. From the project root install both sets of dependencies. The source demo needs Vite on port 5173. The portable ZIP chooses a free port, so use the source checkout for this example.

```powershell
npm ci --prefix MCP
npm ci --prefix Frontend
```

1. Double-click [Show-TripFlow.cmd](src/scripts/Show-TripFlow.cmd) or run `node MCP/src/demo.mjs` from the repository root. Leave the window open. The [client](src/demo.mjs) starts Vite if port 5173 is free and connects over stdio. An occupied port should already serve TripFlow.
2. Each run creates a July 10–15, 2027 draft for three, updates preferences, selects the cheapest hotel with a known price and picks two places.
3. Open or refresh the [demo board](http://127.0.0.1:5173/dashboards/demo). Open the plan and expenses for the $1,200 draft. Expect $771 in the equivalent ruble amount. Stopping Vite clears local drafts.

## Why expose only two tools?

<a href="src/worker.ts"><img align="left" src="../docs/art/cards/sandbox.svg" width="350" alt="24 method calls, 45 seconds and 32 MiB per invocation"></a>

[Code Mode](https://github.com/AndZas/TripFlow/commit/86e915025d30b8b24aff10c79be85951bf138a53) lets the agent discover a small set of signatures, then combine several operations in one script. A hotel comparison can filter prices inside the worker and return a single row.

[server.ts](src/server.ts) starts a worker with an empty environment and passes it the method names. [worker.ts](src/worker.ts) sends each call over a numbered JSON message. The host checks arguments, adds credentials and returns a value or error. The **24-call limit** counts method calls. One method can make multiple HTTP requests.

<br clear="both">

## Agent setup

From the repository root in PowerShell, with Node.js on PATH, register the server and open a fresh chat.

```powershell
codex mcp add tripflow-demo --env TRIPFLOW_DEMO=1 -- node (Resolve-Path MCP/src/server.ts).Path
codex mcp get tripflow-demo
```

Try this prompt.

> Use tripflow-demo to create a draft on the Moscow demo board. Two travelers, August 20–23, 2027, budget $800 (send `budgetRub: 80000`). Choose the cheapest hotel with a known price and Muzeon Park. Show the remaining budget and keep the card private.

Call `search` with `{}` for all signatures or `{"query":"hotel"}` to filter. Pass JavaScript in the `code` field of `execute`. This example lists cards on the first board.

```js
async () => {
  const [board] = await tripflow.listDashboards()
  if (!board) return []
  const { cards } = await tripflow.getDashboard(board.id)
  return cards.map(({ id, trip, isPublished }) => ({ id, trip, isPublished }))
}
```

Return only the fields you need. The script runs in QuickJS without direct access to Node.js, files, tokens or arbitrary URLs.

## What happens if a script stops?

<a href="src/tripflow.ts"><img align="right" src="../docs/art/cards/agent-write.svg" width="350" alt="updateCard reads current trip details, merges fields and sends PUT"></a>

[updateCard](src/tripflow.ts) accepts a patch, but the backend expects a complete trip. The host reads the card, merges the supplied fields and sends PUT. Two editors can overwrite each other between those calls.

Writes take effect as they finish. After a timeout, call `getCard` with the saved IDs before retrying. If search is pending, continue with `waitForResults`. If creation returned no ID, read the board first to avoid a second draft. [Test cases](tests/server.test.mjs)

<br clear="both">

## Connect to C#

[Start the backend](../Backend/README.md) with PostgreSQL and configure [Python integration](../Backend/README.md#python-integration) for live search. Configure your MCP client to run `node` with the absolute path to [src/server.ts](src/server.ts).

| Variable | Value |
|---|---|
| `TRIPFLOW_DEMO` | Remove or set to `0`. Without `--live`, `1` selects the demo and ignores the C# token. |
| `TRIPFLOW_BACKEND_URL` | C# origin without `/api`, default `http://127.0.0.1:5080`. Use HTTPS remotely. |
| `TRIPFLOW_ACCESS_TOKEN` | Raw `accessToken` from `POST /api/auth/login` for one test account. Renew and restart MCP on expiry. |

Keep tokens out of prompts and Git. Open React with the same account and backend. Follow `generate` with `waitForResults`. Repeat for the same IDs while pending. Hotels and places finish independently. For partial results select available `items[].id` without `needsReview`. Run `recalculateBudget` for `not_started` or `stale`. Treat `isLowerBound` as a minimum.

From `MCP/` run `npm run check` and `npm test` with mocked HTTP responses. Use `npm run demo` for the end-to-end example.

---

<div align="center">

[Code map](../README.md#code-map) · [Documentation](../docs/README.md)

<a href="../Frontend/README.md"><img width="116" src="../docs/art/tag-frontend.svg" alt="React"></a> <a href="../Backend/README.md"><img width="116" src="../docs/art/tag-dotnet.svg" alt="ASP.NET"></a> <a href="../API/README.md"><img width="116" src="../docs/art/tag-python.svg" alt="FastAPI"></a> <a href="../data/README.md"><img width="116" src="../docs/art/tag-data.svg" alt="JSON"></a>

</div>
