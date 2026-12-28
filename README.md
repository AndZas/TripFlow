<div align="center">

**English** · [Русский](README.ru.md) · [Planner](https://andzas.github.io/TripFlow/) · [Docs](docs/README.md) · [API guide](API/README.md) · [Report an issue](https://github.com/AndZas/TripFlow/issues/new/choose)

<a href="https://andzas.github.io/TripFlow/"><img width="100%" src="docs/art/headers/tripflow.svg" alt="TripFlow"></a>

**Plan a trip together. Compare the cost for everyone and vote on the plan you like.**

<a href="https://andzas.github.io/TripFlow/"><img width="186" src="docs/art/demo.svg" alt="Try the planner"></a> &nbsp; <a href="https://andzas.github.io/TripFlow/api/"><img width="186" src="docs/art/portal.svg" alt="Explore the API"></a> &nbsp; <a href="https://github.com/AndZas/TripFlow/releases/latest"><img width="186" src="docs/art/zip.svg" alt="Download ZIP"></a>

[![Checks](https://github.com/AndZas/TripFlow/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/AndZas/TripFlow/actions/workflows/checks.yml) [![Pages](https://github.com/AndZas/TripFlow/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/AndZas/TripFlow/actions/workflows/pages.yml) [![Release](https://img.shields.io/github/v/release/AndZas/TripFlow?color=226554&label=release)](https://github.com/AndZas/TripFlow/releases/latest) [![Contributors](https://img.shields.io/github/contributors/AndZas/TripFlow?color=7553bb)](https://github.com/AndZas/TripFlow/graphs/contributors) [![Issues](https://img.shields.io/github/issues/AndZas/TripFlow?color=ad521e)](https://github.com/AndZas/TripFlow/issues) [![MIT](https://img.shields.io/badge/license-MIT-22594a)](LICENSE)

</div>

<div align="center">

[The trip](#one-trip-two-plans) · [Python API](#inside-the-api) · [Agent](#let-an-agent-plan-for-three) · [Downloads](#take-it-offline) · [Local setup](#run-locally) · [Code map](#code-map) · [Contributors](#contributors)

</div>

## One trip, two plans

<sub>Illustrative USD amounts throughout this tour use $1 = 100 RUB. The app and API use whole rubles.</sub>

<a href="https://andzas.github.io/TripFlow/"><img align="right" src="docs/art/cards/vote.svg" width="365" alt="Two Moscow plans with group budgets and votes"></a>

**Five nights or a weekend?** Anna has $750 for two people. Max would rather spend a weekend by the river. They can put both ideas on the same board and see who prefers which.

[Sign in to TripFlow](https://andzas.github.io/TripFlow/) with a sample email such as `anna@example.test`. Open the Moscow demo board and create a trip option. A draft stays private until you publish it. You only need a city, dates, party size and a budget.

[Board screenshot](docs/images/votes.png) · [Trip settings](docs/images/parameters.png)

<br clear="both">

### Keep the hotel, explore more places

<a href="docs/images/hotel.png"><img align="left" src="docs/art/cards/stay.svg" width="365" alt="Two rooms at $27 for five nights"></a>

Pick the hotel at **$27 per room per night**. Two rooms for five nights cost **$270**. Ask for more options whenever you like. Your selection stays in place.

Add the city museum at $6.50 per person and a free walk through Muzeon Park. A gallery with no ticket price would turn the estimate into a lower bound.

[Hotel selection](docs/images/hotel.png) · [Places and tickets](docs/images/places.png)

<br clear="both">

### Check the total, then vote

<a href="docs/images/budget.png"><img align="right" src="docs/art/cards/sum.svg" width="365" alt="$544 for two travelers"></a>

Five nights mean six days of meals and local travel. With tickets and a 10% reserve, the total comes to **$544**. That leaves **$206**. Travel to the city is separate.

Publish your plan. Create an invitation link and open it in a fresh tab in the same browser. Enter a second email such as `max@example.test`, join the board and vote. If the author edits the plan, the vote still counts and Max can confirm or withdraw it.

[Cost breakdown](docs/images/budget.png) · [Full plan](docs/images/plan.png) · [Mobile](docs/images/mobile.png)

<br clear="both">

> [!NOTE]
> The [planner](https://andzas.github.io/TripFlow/) and [API portal](https://andzas.github.io/TripFlow/api/) use sample data and a Russian interface. Email is a local profile name. Leave the password blank. Both interfaces search a [local city index](Frontend/src/mock/GEONAMES.md). Open a new tab in the same browser for each traveler. Plans stay on this device until you reset the demo or clear site data. Use the [backend](#with-postgresql) to collaborate across devices.

## Inside the API

<a href="https://andzas.github.io/TripFlow/api/#console"><img align="left" src="docs/art/cards/request.svg" width="365" alt="From POST to a completed task"></a>

C# creates separate tasks for hotels and places. FastAPI checks sources and returns prices. After selection, a third task estimates everyday expenses. C# checks the card version and adds lodging and tickets once.

[Open the API console](https://andzas.github.io/TripFlow/api/#console) and enter a test email to edit JSON and try a conflicting task ID. The simulator runs entirely in your tab.

[API walkthrough](API/README.md) · [HTTP contract](docs/CONTRACT.md) · [Research](docs/history.md)

<br clear="both">

## Let an agent plan for three

<a href="MCP/README.md"><img align="right" src="docs/art/cards/agent-card.svg" width="365" alt="A private draft for three costs $771 and leaves $429"></a>

**What if a third friend joins?** The [local MCP demo](MCP/README.md#demo) creates a separate draft for July 10–15. The agent picks the cheapest hotel with a known price, a museum and a free park.

That leaves **$429** of the **$1,200** budget. Open the board, swap the hotel and see what changes. You decide when to publish.

[Read the script](MCP/src/demo.mjs) · [Connect an agent](MCP/README.md#agent-setup)

<br clear="both">

## From city to estimate

<a href="#code-map"><picture><source media="(max-width: 640px)" srcset="docs/art/flows/route-trip-mobile.svg"><img width="100%" src="docs/art/flows/route-trip.svg" alt="Choose a city, plan in React or MCP, search with FastAPI and total the cost in C#"></picture></a>

**Why does the total sometimes say “at least”?** Add the gallery to Anna’s museum and park visit. A free park adds exactly zero. The gallery has no published ticket price. The group still needs at least **$544**, but the planner can no longer promise how much money will be left.

[Try it on the board](https://andzas.github.io/TripFlow/) · [How tickets count](Backend/README.md#search-and-estimates) · [Browse the city catalog](data/README.md)

## Take it offline

<p align="center">
<a href="https://github.com/AndZas/TripFlow/releases/latest/download/TripFlow-win-x64.zip"><img width="47%" src="docs/art/downloads/pack-windows.svg" alt="Download ZIP · Windows x64"></a> &nbsp; <a href="https://github.com/AndZas/TripFlow/releases/latest/download/TripFlow-node.zip"><img width="47%" src="docs/art/downloads/pack-node.svg" alt="Download ZIP · Node.js 24"></a>
</p>

[All builds](https://github.com/AndZas/TripFlow/releases/latest) · [Checksums](https://github.com/AndZas/TripFlow/releases/latest/download/SHA256SUMS.txt)

| Platform | Start the portable demo |
|---|---|
| [Windows x64](https://github.com/AndZas/TripFlow/releases/latest/download/TripFlow-win-x64.zip) | Extract the whole ZIP and double-click **Start-TripFlow.cmd**. Node.js is bundled. |
| [macOS, Linux or Windows](https://github.com/AndZas/TripFlow/releases/latest/download/TripFlow-node.zip) | Install Node.js 24 and run `node server.mjs` inside the extracted `TripFlow` directory. |

If the browser stays closed, open the URL printed in the terminal. The [v1.3.1 release](https://github.com/AndZas/TripFlow/releases/tag/v1.3.1) includes the full Moscow example. Use a private window to join with another test account on the same computer. Changes last until the server stops.

## Run locally

### Frontend only

Use Node.js 24. From the repository root, run these commands and open the demo from the Vite sign-in page.

```sh
cd Frontend
npm ci
npm run dev
```

### With PostgreSQL

Start Docker with Linux containers. Set `TRIPFLOW_POSTGRES_PASSWORD` in `Backend/.env` and run the following from the repository root.

```sh
docker compose -f Backend/compose.yaml up --build -d
cd Frontend
npm ci
npm run dev:backend
```

Check [backend health](http://127.0.0.1:5080/api/health), open the Vite URL and register. For live recommendations, set `API_TRIPFLOW` in `Backend/.env` to a key from the [Python portal](API/README.md#developer-portal). Add `GEOAPIFY_API_KEY` for more cities. Recreate the backend container after editing its environment.

[Run FastAPI](API/README.md#local-setup) · [Connect C#](Backend/README.md#python-integration) · [Deploy on Amvera](Backend/README.md#amvera) · [Render](API/README.md#render)

## Code map

| Component | Responsibility |
|---|---|
| <a href="Frontend/README.md"><img width="130" src="docs/art/tag-frontend.svg" alt="React client"></a> | Trip editor, board, comparisons and voting |
| <a href="Backend/README.md"><img width="130" src="docs/art/tag-dotnet.svg" alt="ASP.NET Core"></a> | Accounts, invitations, access rules, votes, task polling and final totals |
| <a href="API/README.md"><img width="130" src="docs/art/tag-python.svg" alt="FastAPI"></a> | Preference parsing, search, price evidence, expense estimates and metrics |
| <a href="MCP/README.md"><img width="130" src="docs/art/tag-agent.svg" alt="MCP"></a> | Create a draft and plan a trip from an agent |
| <a href="data/README.md"><img width="130" src="docs/art/tag-data.svg" alt="Shared data"></a> | Starter cities, coordinates and reference rates for daily expenses |

<details><summary>Service diagram</summary>

```mermaid
flowchart LR
    R["React · TypeScript"] -->|"/api"| C["ASP.NET Core"]
    M["MCP · Code Mode"] --> C
    C --> DB[("PostgreSQL")]
    C -->|"Tasks and polling"| P["FastAPI"]
    P --> S["DeepSeek · Geoapify · web sources"]
    P --> D["Rates and cache"]
```

</details>

## Contributors

We built TripFlow as a university project in a team of three. Our shared test was a trip that changed after someone voted. One traveler picks a hotel, a friend votes, then the author swaps rooms. The estimate should change and the friend should still have a say.

<div align="center">

<a href="https://github.com/AndZas"><img width="77" height="77" src="docs/art/profile-AndZas.svg" alt="@AndZas"></a> &nbsp; &nbsp; <a href="https://github.com/am1rch1k"><img width="77" height="77" src="docs/art/profile-am1rch1k.svg" alt="@am1rch1k"></a> &nbsp; &nbsp; <a href="https://github.com/VitalyLoktev"><img width="77" height="77" src="docs/art/profile-VitalyLoktev.svg" alt="@VitalyLoktev"></a>

[@AndZas](https://github.com/AndZas) · Python &amp; MCP &nbsp; / &nbsp; [@am1rch1k](https://github.com/am1rch1k) · React &nbsp; / &nbsp; [@VitalyLoktev](https://github.com/VitalyLoktev) · C#

</div>

[Commit history](https://github.com/AndZas/TripFlow/graphs/contributors) · [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Accessibility](ACCESSIBILITY.md) · [Security](SECURITY.md)

[Documentation](docs/README.md) · [Early requirements](docs/mvp-functional-requirements.md) · [Research notes](docs/history.md) · [MIT license](LICENSE)

Room photos come from the teaching prototype. Muzeon Park photo by [Perituss, CC0 1.0](https://commons.wikimedia.org/wiki/File:Moscow_2026-08-26_059.jpg). See [third-party data terms](docs/EXTERNAL_APIS.md).

[↑ Back to the tour](#one-trip-two-plans)
