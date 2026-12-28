<div align="center">

**English** · [Русский](README.ru.md) · [TripFlow](../../../README.md) · [FastAPI guide](../../README.md)

<a href="https://andzas.github.io/TripFlow/api/"><img width="100%" src="../../../docs/art/headers/play.svg" alt="TripFlow API · GitHub Pages"></a>

**Test the task lifecycle in your browser without credentials.**

<a href="https://andzas.github.io/TripFlow/api/"><img width="186" src="../../../docs/art/portal.svg" alt="Explore the API"></a> &nbsp; <a href="https://andzas.github.io/TripFlow/api/#console"><img width="186" src="../../../docs/art/console.svg" alt="JSON console"></a>

</div>

## Try a free visit

Sign in or request access with a test email. Both forms open the portal immediately. The first email in this tab becomes the owner. Further addresses open developer profiles. Leave the password blank.

Choose Kazan from the suggestions in the builder and set the admission ceiling to **$0** (free entry). Search for places only. Only Black Lake Park qualifies. Open the JSON request in the console, change `maxTotalRub` to `null` and send POST. Check GET after two seconds. The museum can now appear too.

## What runs locally

- **Builder** searches the four [starter cities](../../../data/destinations.json) and the [local GeoNames index](../../../Frontend/src/mock/GEONAMES.md). Multiply nightly rate by people and nights. Daily expenses include departure day. See the [rate sheet](https://andzas.github.io/TripFlow/api/catalog.html). A few Russian words for metro, breakfast, museums, walks, parks and free entry influence ranking. Complex conditions need the live service.
- **Console** simulates POST, GET, retries, conflicts and a subset of [input checks](../../../docs/CONTRACT.md). Enable key checking, send a request, issue a demo key, try again and revoke it.
- **Activity and metrics** include example history and your own actions. The owner can change a developer’s role. Clearing portal data leaves the planner intact.

## How the simulator reuses the portal

<a href="build.mjs"><img align="right" src="../../../docs/art/cards/sandbox-http.svg" width="350" alt="The portal calls a browser task store"></a>

The [static portal](https://andzas.github.io/TripFlow/api/) shares the editor and metrics UI with FastAPI. [build.mjs](build.mjs) copies the original assets and checks that every replacement matches exactly once. A renamed binding stops the build, which makes drift visible.

[demo.js](demo.js) handles calls inside the page. [tasks.js](tasks.js) supplies task states so you can practice polling without sending a request to a provider.

<br clear="both">

## Build and test

Follow the [static build steps](../../../Frontend/README.md#static-preview) with Node.js 24 and Chrome. [build.mjs](build.mjs) assembles the [portal assets](../tripflow_api/portal_assets/), replaces the network handler with [demo.js](demo.js) in the assembled copy and generates a price sheet from [catalog.js](catalog.js). Photos come from the neighboring `demo-media/` directory.

[Tasks](tasks.js) and [metrics](metrics-demo.js) run in the browser. The demo sets `connect-src 'none'`. It keeps up to 150 tasks, 1,500 request entries and sample profiles in tab-scoped `sessionStorage`. If storage is unavailable, state lasts until refresh. Use sample data only. Pages provides no FastAPI endpoint or live credentials.

The [Chrome test](../../../Frontend/tests/api-pages.test.mjs) covers search, estimates, console retries, log, accounts and mobile navigation. The [Pages workflow](../../../.github/workflows/pages.yml) publishes both demos from `main`.
