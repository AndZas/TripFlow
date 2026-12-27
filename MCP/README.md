<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [Demo](#demo) · [Agent](#agent-setup) · [C#](#connect-to-c)

<a href="../README.md"><img width="100%" src="../docs/art/mcp.svg" alt="TripFlow MCP"></a>

**Give an agent the tools to build a draft and check the cost.**

</div>

The agent discovers methods with `search` and calls them with `execute`. Open the resulting trip on the regular dashboard. When the [Amvera instance](TEACHER.md) is available, `--live` uses the published backend and a session stored in the home directory. The Python key stays on the server.

## Demo

Use Node.js 24. From the project root install both sets of dependencies. The source demo needs Vite on port 5173. The portable ZIP chooses a free port, so use the source checkout for this example.

```powershell
npm ci --prefix MCP
npm ci --prefix Frontend/TripFlow
```

1. Double-click [Show-TripFlow.cmd](Show-TripFlow.cmd) or run `node MCP/demo.mjs` from the repository root. Leave the window open. The [client](demo.mjs) starts Vite if port 5173 is free and connects over stdio. An occupied port should already serve TripFlow.
2. Each run creates a July 10–15, 2027 draft for three, updates preferences, selects the cheapest hotel with a known price and picks two places.
3. Open or refresh the [demo board](http://127.0.0.1:5173/dashboards/demo). In the 120,000 ₽ card, select **План и расходы**. Expect 77,100 ₽. Stopping Vite clears local drafts.

## Agent setup

From the repository root in PowerShell, with Node.js on PATH, register the server and open a fresh chat.

```powershell
codex mcp add tripflow-demo --env TRIPFLOW_DEMO=1 -- node (Resolve-Path MCP/src/server.ts).Path
codex mcp get tripflow-demo
```

Try this prompt.

> Use tripflow-demo to create a draft on the “Поездка в Москву” board. Two travelers, August 20–23, 2027, budget 80,000 ₽. Choose the cheapest hotel with a known price and Muzeon Park. Show the remaining budget and keep the card private.

Call `search` with `{}` for all signatures or `{"query":"hotel"}` to filter. Pass JavaScript in the `code` field of `execute`. This example lists cards on the first board.

```js
async () => {
  const [board] = await tripflow.listDashboards()
  if (!board) return []
  const { cards } = await tripflow.getDashboard(board.id)
  return cards.map(({ id, trip, isPublished }) => ({ id, trip, isPublished }))
}
```

Each invocation runs QuickJS in a worker with 24 operations, 45 seconds and a 32 MiB heap. The guest receives TripFlow methods over JSON without direct access to Node.js, files, tokens or arbitrary URLs. Return only the fields you need. Changes apply immediately. Check state before retrying. Concurrent edits can overwrite one another because a partial edit reads and replaces the whole parameter set.

## Connect to C#

[Start the backend](../Backend/README.md) with PostgreSQL and configure [Python integration](../Backend/README.md#python-integration) for live search. Configure your MCP client to run `node` with the absolute path to [src/server.ts](src/server.ts).

| Variable | Value |
|---|---|
| `TRIPFLOW_DEMO` | Remove or set to `0`. A value of `1` forces the demo and ignores the C# token. |
| `TRIPFLOW_BACKEND_URL` | C# origin without `/api`, default `http://127.0.0.1:5080`. Use HTTPS remotely. |
| `TRIPFLOW_ACCESS_TOKEN` | Raw `accessToken` from `POST /api/auth/login` for one test account. Renew and restart MCP on expiry. |

Keep tokens out of prompts and Git. Open React with the same account and backend. Follow `generate` with `waitForResults`. Repeat for the same IDs while pending. Hotels and places finish independently. For partial results select available `items[].id` without `needsReview`. Run `recalculateBudget` for `not_started` or `stale`. Treat `isLowerBound` as a minimum.

From `MCP/` run `npm run check` and `npm test` with mocked HTTP responses. Use `npm run demo` for the end-to-end example.
