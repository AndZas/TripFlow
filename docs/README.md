<div align="center">

**English** · [Русский](README.ru.md) · [Project tour](../README.md) · [Design history](history.md)

<a href="../README.md"><img width="100%" src="art/headers/docs.svg" alt="TripFlow documentation"></a>

**Pick a component or follow a trip from its first draft to the group estimate.**

<a href="../Frontend/README.md"><img width="116" src="art/tag-frontend.svg" alt="React"></a> <a href="../Backend/README.md"><img width="116" src="art/tag-dotnet.svg" alt="ASP.NET"></a> <a href="../API/README.md"><img width="116" src="art/tag-python.svg" alt="FastAPI"></a> <a href="../MCP/README.md"><img width="116" src="art/tag-agent.svg" alt="MCP"></a> <a href="../data/README.md"><img width="116" src="art/tag-data.svg" alt="JSON"></a>

</div>

## Who can see a draft?

<a href="../Backend/README.md"><img align="right" width="350" src="art/cards/guide.svg" alt="React and MCP share the same ASP.NET application API"></a>

Save a plan in the [editor](../Frontend/src/pages/dashboard/). Until you publish it, only you can see it. The [backend](../Backend/src/) checks board permissions for both the browser and the MCP client.

Publish the plan, vote from a second account, then edit the dates as the author. The vote still counts. The second traveler can review the new version and confirm the vote.

[Board screenshots](images/) · [City data](../data/README.md)

<br clear="both">

## Where did the search result go?

<a href="BACKEND-HANDOFF.md"><img align="left" width="350" src="art/cards/request.svg" alt="After a 202 response, poll the task by ID for results"></a>

`202 Accepted` means the service has the job. Follow the URL in `Location` to check its status. Compare the response with the [C# payload examples](BACKEND-HANDOFF.md) and the [HTTP contract](CONTRACT.md).

For partial results, find the task in the [portal](PORTAL.md). Check [provider limits](EXTERNAL_APIS.md) and compare the outcome with the [search and budget scenarios](SCENARIOS.md).

[FastAPI architecture](ARCHITECTURE.md) · [Service code](../API/src/tripflow_api/) · [Portal screenshots](images/api/)

<br clear="both">

## How does an agent change just one field?

<a href="../MCP/src/"><img align="right" width="350" src="art/cards/agent-write.svg" alt="Read the card, merge the changed fields, then write it back"></a>

In the [local MCP demo](../MCP/README.md), ask the agent to change just the preferences. Compare the dates and budget before and after. The [MCP server](../MCP/src/) reads the current card before writing so it can preserve other fields.

The [live walkthrough](TEACHER.md) creates real records. Use a separate account for the [sample prompt](AGENT-PROMPT.md) and review the draft in the browser before publishing.

<br clear="both">

## How the project evolved

The [early requirements](mvp-functional-requirements.md) include ideas still under discussion. The [project history](history.md) links to the original experiments and their code.

The five component guides are bilingual. Detailed engineering notes and walkthroughs are in Russian.

[Site screenshots](images/) · [API portal](images/api/) · [Vector artwork](art/)
