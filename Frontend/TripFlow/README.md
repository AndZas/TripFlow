<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../../README.md) · [Backend](../../Backend/README.md) · [Builds](#builds)

<a href="../../README.md"><img width="100%" src="../../docs/art/web.svg" alt="TripFlow React"></a>

**Create a plan, check the group total and publish it to the board.**

<a href="https://andzas.github.io/TripFlow/demo/"><img width="186" src="../../docs/art/demo.svg" alt="Try the planner"></a> &nbsp; <a href="https://github.com/AndZas/TripFlow/releases/latest"><img width="186" src="../../docs/art/zip.svg" alt="Download ZIP"></a>

</div>

## GitHub Pages

<a href="../../docs/images/hotel.png"><img align="right" src="../../docs/art/stay.svg" width="365" alt="Select a room"></a>

[Open the board](https://andzas.github.io/TripFlow/demo/) and choose Anna or Max in the top menu. Use the other traveler’s invitation and select **Вступить** to join. Both profiles use IndexedDB in this browser. Each change runs in one transaction. Reset clears both profiles.

This mode uses four sample cities and makes no requests to C#, FastAPI or providers. The [v1.3.1 ZIP](https://github.com/AndZas/TripFlow/releases/latest) includes a complete search for Moscow. Local Node demos keep changes in memory until the process exits.

<br clear="both">

## Local setup

Clone the whole repository for [shared data](../../shared/README.md). In `Frontend/TripFlow` with Node.js 24, run `npm ci` once.

| Command | Data | Next step |
|---|---|---|
| `npm run dev` | Vite process memory | Open **Открыть демо** or `/dashboards/demo` |
| `npm run dev:backend` | PostgreSQL through C# | [Start C#](../../Backend/README.md#docker), then register at the Vite URL |
| `npm run build:demo` | Portable server memory | Run `node portable-dist/server.mjs` and open the printed address |

Vite proxies `/api` to `http://127.0.0.1:5080`. Override `TRIPFLOW_BACKEND_URL` before starting Vite. Keep provider keys on the backend. Client environment values can be read in the browser.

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
| [boards.ts](mock/boards.ts) · [card.ts](mock/card.ts) | Demo behavior and pricing |
| [api.ts](mock/api.ts) · [browser.ts](mock/browser.ts) | Node adapter and Pages storage |

## Builds

`npm run build` checks types and creates `dist/`. The [backend Dockerfile](../../Backend/Dockerfile) copies it to `wwwroot`. Use `npm run preview` with C# running to test locally.

```sh
npm run build:demo
node --test portable/server.test.mjs
node portable-dist/server.mjs --no-browser
```

[Portable build](portable/build.mjs) writes the client and server to `portable-dist/`. Copy the full directory. The Windows ZIP adds Node and its license. The [server](portable/server.ts) binds to a free port on `127.0.0.1`. Use `--no-browser` to suppress automatic opening on Windows.

### Static preview

Install Chrome for browser tests. Run these commands from `Frontend/TripFlow`.

```sh
npm run build:pages
npm run test:pages
python -m http.server 8000 --bind 127.0.0.1 --directory pages-dist
```

Open the [planner](http://127.0.0.1:8000/demo/) and [API sandbox](http://127.0.0.1:8000/api/). Relative URLs and HashRouter support a subdirectory. [Pages](../../.github/workflows/pages.yml) runs [planner tests](tests/pages.test.mjs) and [portal tests](tests/api-pages.test.mjs), adds the overview from `docs/` and publishes from `main`. [Simulator internals](../../API/pages/README.md)
