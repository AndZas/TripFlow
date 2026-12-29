# Contributing to TripFlow

[Project tour](README.md) · [Open an issue](https://github.com/AndZas/TripFlow/issues/new/choose) · [Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Accessibility](ACCESSIBILITY.md)

TripFlow is a completed university project. You can [report a bug](https://github.com/AndZas/TripFlow/issues/new?template=01-bug.yml), [correct the documentation](https://github.com/AndZas/TripFlow/issues/new?template=02-docs.yml), [report an accessibility barrier](https://github.com/AndZas/TripFlow/issues/new?template=03-accessibility.yml) or [suggest an improvement](https://github.com/AndZas/TripFlow/issues/new?template=04-idea.yml) in English or Russian.

Start with one trip you can reproduce. For example, choose two places, ask for more suggestions and check whether both places stay selected. For a bug fix, describe the expected result and add a test that reproduces the problem.

## Getting started

1. Fork the repository and branch from an up-to-date `main`. The team uses `deploy/api` for Python releases on Render.
2. Run the component you plan to change. The demo is enough for most UI work. To test permissions, use two test accounts and an isolated database.
3. Before changing permissions, budget calculations or an API contract, discuss an example in an issue. Explain what the author and a second traveler would each see.

## Checking your changes

Start in the repository root unless a row specifies a directory.

| Area | How to check it |
|---|---|
| [React](Frontend/README.md) | Run `npm ci --prefix Frontend` and `npm run build --prefix Frontend`. Try the flow on wide and narrow screens and with a keyboard. |
| [Portable demo](Frontend/README.md#builds) | After installing the frontend dependencies, run `npm run build:demo --prefix Frontend` and `node Frontend/portable-dist/server.mjs`. Test sign-in and a budget estimate offline. |
| [Backend](Backend/README.md) | Run `dotnet build Backend/src/TripFlow.Backend.csproj` and `node --test Backend/tests/planning.test.mjs`. The integration test needs Docker. |
| [Python](API/README.md#tests) | In `API/`, run `python -m pip install -r requirements.txt` and `python -m unittest discover -s tests -v`. |
| [MCP](MCP/README.md) | In `MCP/`, run `npm ci`, `npm run check` and `npm test`. |
| [Shared cities](data/README.md) | Check the JSON, search for the city and verify the coordinates on a saved card. |
| Documentation | Check links, anchors, JSON examples, image descriptions and both language versions of any bilingual guide. |

## Opening a pull request

Target `main` and show one example before and after the change. For an API change, include a redacted request and response. For a UI change, include a screenshot and the mode you used. List completed checks and any that require external keys. Review the staged files and run `git diff --cached --check`.

Keep passwords, keys, session files, database dumps and request logs local. Credit the source and usage terms of new illustrations. For new data, identify which prices came from a source, which you calculated and which remain unknown.
