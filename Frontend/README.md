<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../README.md) · [Backend](../Backend/README.md) · [Editor](#what-happens-when-you-pick-a-hotel) · [Setup](#local-setup) · [Builds](#builds)

<a href="../README.md"><img width="100%" src="../docs/art/headers/web.svg" alt="TripFlow React"></a>

**Create a plan, check the group total and publish it to the board.**

<a href="https://andzas.github.io/TripFlow/"><img width="186" src="../docs/art/demo.svg" alt="Try the planner"></a> &nbsp; <a href="https://github.com/AndZas/TripFlow/releases/latest"><img width="186" src="../docs/art/zip.svg" alt="Download ZIP"></a>

</div>

## GitHub Pages

<a href="../docs/images/places.png"><img align="right" src="../docs/art/cards/editor.svg" width="365" alt="Museum and free park selected for two people"></a>

[Open TripFlow](https://andzas.github.io/TripFlow/) and enter a test email. Sign-in and registration open the same local profile for the same address. Leave the password blank. Open the Moscow demo board or create your own. Create an invitation link and paste it into a new tab in the same browser. Enter a different test email and join. Tabs share IndexedDB but sign in separately. Reset clears all local test accounts and plans.

The illustration uses $1 = 100 RUB for readability. The app displays rubles. Search accepts local and Latin names from the [GeoNames index](src/mock/GEONAMES.md) and the four built-in cities. The selected city and coordinates stay on the card. There are no calls to C#, FastAPI or providers. The [v1.3.1 ZIP](https://github.com/AndZas/TripFlow/releases/latest) includes a complete search for Moscow. Local Node demos keep changes in memory until the process exits.

<br clear="both">

## What happens when you pick a hotel?

<a href="src/pages/dashboard/ui/CardPlanner.tsx"><picture><source media="(max-width: 640px)" srcset="../docs/art/flows/route-web-mobile.svg"><img width="100%" src="../docs/art/flows/route-web.svg" alt="Edit a trip, save a selection, refresh pending work and display the estimate"></picture></a>

1. **Start a plan.** [CardPlanner](src/pages/dashboard/ui/CardPlanner.tsx) saves changed fields and loads the detailed card. Its `missingTarget` helper asks for hotels and places together if both are missing. A same-day trip skips the hotel search.
2. **Save a choice.** [PlannerChoices](src/pages/dashboard/ui/PlannerChoices.tsx) shows the suggestions. The [dashboard client](src/pages/dashboard/api/dashboard.ts) sends the selected item’s `id`. For places, clicking one checkbox sends the entire updated list of IDs.
3. **Wait for the card.** While hotels, places or the budget are `pending`, the editor schedules a refresh after 1.2 seconds in a demo or 2.5 seconds with C#. A new action cancels the outstanding poll. After a lost search response, the editor reads the card to see if the request started.
4. **Read the estimate.** [PlanSummary](src/pages/dashboard/ui/PlanSummary.tsx) labels a lower bound as a minimum and hides the balance when `remainingRub` is null. A stale estimate prompts recalculation. A selection with `needsReview` must be resolved first.

### Where does a click go?

[The router](src/app/main.tsx) uses `HashRouter` on Pages so refreshing a deep link loads the static app. Other builds use `BrowserRouter`. The [HTTP client](src/shared/api/client.ts) takes the current identity from `sessionStorage` and chooses the destination.

| Mode | Request path | What survives a reload? |
|---|---|---|
| Pages | [browserRequest](src/mock/browser.ts) → IndexedDB | All local profiles and plans in this browser |
| Vite demo or ZIP | `/api` → [Node adapter](src/mock/api.ts) | Boards in the running process |
| Connected app | `/api` → [C#](../Backend/README.md) → PostgreSQL | Stored trips across server restarts |

**Try a day trip.** Set both dates to the same day. Pick the free park, then add a place without a ticket price. Compare the minimum with the earlier total. The [demo calculator](src/mock/card.ts) counts one day of meals and transport and zero nights.

## Why a city needs an ID

<a href="src/pages/dashboard/ui/TripParameters.tsx"><img align="left" src="../docs/art/cards/autocomplete.svg" width="350" alt="A Moscow suggestion resolves to ru-moscow"></a>

Type part of a name in [TripParameters](src/pages/dashboard/ui/TripParameters.tsx). Local matches appear immediately. After **250 ms**, the client asks for suggestions. A new search cancels the previous timer and request. The component also compares the response query to the current text.

[Inline suggestions](https://github.com/AndZas/TripFlow/commit/6c2fd07a20dfbf695d250d8c1a6116fed843c1d6) keep the selected city visible even if a later search omits it. Results merge by ID. Selecting a row gives the form a stable `destinationId`. Free text alone cannot identify the city.

<br clear="both">

## Local setup

Clone the whole repository for [shared data](../data/README.md). In `Frontend` with Node.js 24, run `npm ci` once.

| Command | Data | Next step |
|---|---|---|
| `npm run dev` | Vite process memory | Use the demo button or `/dashboards/demo` |
| `npm run dev:backend` | PostgreSQL through C# | [Start C#](../Backend/README.md#docker), then register at the Vite URL |
| `npm run build:demo` | Portable server memory | Run `node portable-dist/server.mjs` and open the printed address |

Vite proxies `/api` to `http://127.0.0.1:5080`. Override `TRIPFLOW_BACKEND_URL` before starting Vite. Keep provider keys on the backend. Client environment values can be read in the browser.

## What if a slow response arrives last?

<a href="src/pages/dashboard/ui/Dashboard.tsx"><img align="right" src="../docs/art/cards/versions.svg" width="350" alt="A vote survives a new card version"></a>

Anna changes hotels while Max has the board open. [Dashboard.updateCard](src/pages/dashboard/ui/Dashboard.tsx) ignores a response for an older version and drops responses for cards already deleted in this view.

A vote can return a shorter card than the editor. On an **equal version**, React keeps the previous recommendations, selection and budget when absent from the reply. A newer version replaces the card. This prevents a vote from erasing the details and a late poll from restoring the old hotel.

<br clear="both">

## Two-user check

1. In the Vite demo create an invitation, open it in a private window on the same computer, register a second test user and follow the invitation.
2. As the author, pick Moscow, two dates, a hotel and two places. Check the estimate, publish and refresh the second browser.
3. Vote as the second user. Edit the card as its author and refresh the other window. The vote remains visible with a review prompt.

## Code map

| File | Responsibility |
|---|---|
| [main.tsx](src/app/main.tsx) | Login, invitations and dashboard routing |
| [client.ts](src/shared/api/client.ts) | Tab session, requests and HTTP errors |
| [Dashboard.tsx](src/pages/dashboard/ui/Dashboard.tsx) | Cards, permissions and voting |
| [CardPlanner.tsx](src/pages/dashboard/ui/CardPlanner.tsx) | Steps, selection and polling |
| [PlanSummary.tsx](src/pages/dashboard/ui/PlanSummary.tsx) | Hotel, totals and lower bounds |
| [boards.ts](src/mock/boards.ts) · [card.ts](src/mock/card.ts) | Demo behavior and pricing |
| [api.ts](src/mock/api.ts) · [browser.ts](src/mock/browser.ts) | Node adapter and Pages storage |

## One editor, three builds

<a href="src/portable/build.mjs"><img align="left" src="../docs/art/cards/bundles.svg" width="350" alt="dist, portable-dist and pages-dist"></a>

The connected app ships as static files in [C# wwwroot](../Backend/Dockerfile). The [portable build](https://github.com/AndZas/TripFlow/commit/05d1a0006c5678292d4235cce79a546309902b57) bundles the Node server separately from the browser app. The server serves both the site and its local API on one loopback port.

[Pages](https://andzas.github.io/TripFlow/) has no Node process. [browser.ts](src/mock/browser.ts) reads and writes a workspace in one IndexedDB transaction. Tabs share board data but keep separate identities. Both demo adapters call [the same board functions](src/mock/boards.ts).

<br clear="both">

## Builds

<a href="src/portable/build.mjs"><img align="right" width="350" src="../docs/art/cards/portable.svg" alt="Web app, server and licenses inside portable-dist"></a>

`npm run build` checks types and creates `dist/`. The [backend Dockerfile](../Backend/Dockerfile) copies it to `wwwroot`. Use `npm run preview` with C# running to test locally.

[Portable build](src/portable/build.mjs) writes the client and server to `portable-dist/`. Copy the full directory. The Windows ZIP adds Node and its license. The [server](src/portable/server.ts) binds to a free port on `127.0.0.1`. Use `--no-browser` to suppress automatic opening on Windows.

<br clear="both">

```sh
npm run build:demo
npm run test:demo
node portable-dist/server.mjs --no-browser
```

### Static preview

Install Chrome for browser tests. Run these commands from `Frontend`.

```sh
npm run build:pages
npm run test:pages
python -m http.server 8000 --bind 127.0.0.1 --directory pages-dist
```

Open the [planner](http://127.0.0.1:8000/) and [API sandbox](http://127.0.0.1:8000/api/). Relative URLs and HashRouter support a subdirectory. [Pages](../.github/workflows/pages.yml) runs [planner tests](tests/pages.test.mjs) and [portal tests](tests/api-pages.test.mjs) and publishes both interfaces from `main`. [Simulator internals](../API/src/pages/README.md)

GitHub Pages serves [404.html](404.html) for missing paths under `/TripFlow/` and `/TripFlow/api/`. The portal variant puts the API link first. Unknown planner routes after `#/` open the same page in the browser. Python’s local server uses its own error page, so open [the preview](http://127.0.0.1:8000/404.html) directly.

---

<div align="center">

[Code map](../README.md#code-map) · [Documentation](../docs/README.md)

<a href="../Backend/README.md"><img width="116" src="../docs/art/tag-dotnet.svg" alt="ASP.NET"></a> <a href="../API/README.md"><img width="116" src="../docs/art/tag-python.svg" alt="FastAPI"></a> <a href="../MCP/README.md"><img width="116" src="../docs/art/tag-agent.svg" alt="MCP"></a> <a href="../data/README.md"><img width="116" src="../docs/art/tag-data.svg" alt="JSON"></a>

</div>
