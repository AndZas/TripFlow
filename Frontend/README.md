<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [Backend](../Backend/README.md) · [Builds](#builds)

<a href="../README.md"><img width="100%" src="../docs/art/web.svg" alt="TripFlow React"></a>

**Create a plan, check the group total and publish it to the board.**

<a href="https://andzas.github.io/TripFlow/demo/"><img width="186" src="../docs/art/demo.svg" alt="Try the planner"></a> &nbsp; <a href="https://github.com/AndZas/TripFlow/releases/latest"><img width="186" src="../docs/art/zip.svg" alt="Download ZIP"></a>

</div>

## GitHub Pages

<a href="../docs/images/places.png"><img align="right" src="../docs/art/editor.svg" width="365" alt="Museum and free park selected for two people"></a>

[Open the board](https://andzas.github.io/TripFlow/demo/) and choose Anna or Max in the top menu. Use the other traveler’s invitation and join the board. Both profiles use IndexedDB in this browser. Each change runs in one transaction. Reset clears both profiles.

The illustration uses $1 = 100 RUB for readability. The app displays rubles. This mode uses four sample cities and makes no requests to C#, FastAPI or providers. The [v1.3.1 ZIP](https://github.com/AndZas/TripFlow/releases/latest) includes a complete search for Moscow. Local Node demos keep changes in memory until the process exits.

<br clear="both">

## What happens when you pick a hotel?

<a href="TripFlow/src/pages/dashboard/ui/CardPlanner.tsx"><picture><source media="(max-width: 640px)" srcset="../docs/art/route-web-mobile.svg"><img width="100%" src="../docs/art/route-web.svg" alt="Edit a trip, save a selection, refresh pending work and display the estimate"></picture></a>

1. **Start a plan.** [CardPlanner](TripFlow/src/pages/dashboard/ui/CardPlanner.tsx) saves changed fields and loads the detailed card. Its `missingTarget` helper asks for hotels and places together if both are missing. A same-day trip skips the hotel search.
2. **Save a choice.** [PlannerChoices](TripFlow/src/pages/dashboard/ui/PlannerChoices.tsx) shows the suggestions. The [dashboard client](TripFlow/src/pages/dashboard/api/dashboard.ts) sends the selected item’s `id`. For places, clicking one checkbox sends the entire updated list of IDs.
3. **Wait for the card.** While hotels, places or the budget are `pending`, the editor schedules a refresh after 1.2 seconds in a demo or 2.5 seconds with C#. A new action cancels the outstanding poll. After a lost search response, the editor reads the card to see if the request started.
4. **Read the estimate.** [PlanSummary](TripFlow/src/pages/dashboard/ui/PlanSummary.tsx) labels a lower bound as a minimum and hides the balance when `remainingRub` is null. A stale estimate prompts recalculation. A selection with `needsReview` must be resolved first.

### Where does a click go?

[The router](TripFlow/src/app/main.tsx) uses `HashRouter` on Pages so refreshing a deep link loads the static app. Other builds use `BrowserRouter`. The [HTTP client](TripFlow/src/shared/api/client.ts) takes the current identity from `sessionStorage` and chooses the destination.

| Mode | Request path | What survives a reload? |
|---|---|---|
| Pages | [browserRequest](TripFlow/mock/browser.ts) → IndexedDB | Both profiles’ plans in this browser |
| Vite demo or ZIP | `/api` → [Node adapter](TripFlow/mock/api.ts) | Boards in the running process |
| Connected app | `/api` → [C#](../Backend/README.md) → PostgreSQL | Stored trips across server restarts |

**Try a day trip.** Set both dates to the same day. Pick the free park, then add a place without a ticket price. Compare the minimum with the earlier total. The [demo calculator](TripFlow/mock/card.ts) counts one day of meals and transport and zero nights.

## Local setup

Clone the whole repository for [shared data](../data/README.md). In `Frontend/TripFlow` with Node.js 24, run `npm ci` once.

| Command | Data | Next step |
|---|---|---|
| `npm run dev` | Vite process memory | Use the demo button or `/dashboards/demo` |
| `npm run dev:backend` | PostgreSQL through C# | [Start C#](../Backend/README.md#docker), then register at the Vite URL |
| `npm run build:demo` | Portable server memory | Run `node portable-dist/server.mjs` and open the printed address |

Vite proxies `/api` to `http://127.0.0.1:5080`. Override `TRIPFLOW_BACKEND_URL` before starting Vite. Keep provider keys on the backend. Client environment values can be read in the browser.

## Two-user check

1. In the Vite demo create an invitation, open it in a private window on the same computer, register a second test user and follow the invitation.
2. As the author, pick Moscow, two dates, a hotel and two places. Check the estimate, publish and refresh the second browser.
3. Vote as the second user. Edit the card as its author and refresh the other window. The vote remains visible with a review prompt.

## Code map

| File | Responsibility |
|---|---|
| [main.tsx](TripFlow/src/app/main.tsx) | Login, invitations and dashboard routing |
| [client.ts](TripFlow/src/shared/api/client.ts) | Tab session, requests and HTTP errors |
| [Dashboard.tsx](TripFlow/src/pages/dashboard/ui/Dashboard.tsx) | Cards, permissions and voting |
| [CardPlanner.tsx](TripFlow/src/pages/dashboard/ui/CardPlanner.tsx) | Steps, selection and polling |
| [PlanSummary.tsx](TripFlow/src/pages/dashboard/ui/PlanSummary.tsx) | Hotel, totals and lower bounds |
| [boards.ts](TripFlow/mock/boards.ts) · [card.ts](TripFlow/mock/card.ts) | Demo behavior and pricing |
| [api.ts](TripFlow/mock/api.ts) · [browser.ts](TripFlow/mock/browser.ts) | Node adapter and Pages storage |

## Builds

`npm run build` checks types and creates `dist/`. The [backend Dockerfile](../Backend/Dockerfile) copies it to `wwwroot`. Use `npm run preview` with C# running to test locally.

```sh
npm run build:demo
node --test portable/server.test.mjs
node portable-dist/server.mjs --no-browser
```

[Portable build](TripFlow/portable/build.mjs) writes the client and server to `portable-dist/`. Copy the full directory. The Windows ZIP adds Node and its license. The [server](TripFlow/portable/server.ts) binds to a free port on `127.0.0.1`. Use `--no-browser` to suppress automatic opening on Windows.

### Static preview

Install Chrome for browser tests. Run these commands from `Frontend/TripFlow`.

```sh
npm run build:pages
npm run test:pages
python -m http.server 8000 --bind 127.0.0.1 --directory pages-dist
```

Open the [planner](http://127.0.0.1:8000/demo/) and [API sandbox](http://127.0.0.1:8000/api/). Relative URLs and HashRouter support a subdirectory. [Pages](../.github/workflows/pages.yml) runs [planner tests](TripFlow/tests/pages.test.mjs) and [portal tests](TripFlow/tests/api-pages.test.mjs), adds the overview from `docs/` and publishes from `main`. [Simulator internals](../API/pages/README.md)

---

<div align="center">

[Code map](../README.md#code-map) &nbsp; **React** · [C#](../Backend/README.md) · [FastAPI](../API/README.md) · [MCP](../MCP/README.md) · [JSON](../data/README.md)

</div>
