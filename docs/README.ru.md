<div align="center">

[English](README.md) · **Русский** · [Обзор проекта](../README.ru.md) · [История решений](history.md)

<a href="../README.ru.md"><img width="100%" src="art/headers/docs.svg" alt="Документация TripFlow"></a>

**Выберите компонент или проследите путь одной поездки от черновика до сметы.**

<a href="../Frontend/README.ru.md"><img width="116" src="art/tag-frontend.svg" alt="React"></a> <a href="../Backend/README.ru.md"><img width="116" src="art/tag-dotnet.svg" alt="ASP.NET"></a> <a href="../API/README.ru.md"><img width="116" src="art/tag-python.svg" alt="FastAPI"></a> <a href="../MCP/README.ru.md"><img width="116" src="art/tag-agent.svg" alt="MCP"></a> <a href="../data/README.ru.md"><img width="116" src="art/tag-data.svg" alt="JSON"></a>

</div>

## Кто видит черновик?

<a href="../Backend/README.ru.md"><img align="right" width="350" src="art/cards/guide-ru.svg" alt="React и MCP работают с общим API приложения на C#"></a>

Сохраните вариант поездки в [редакторе](../Frontend/src/pages/dashboard/). До публикации его видит только автор. [Backend](../Backend/src/) проверяет права пользователя при каждом обращении к доске, в том числе через MCP.

Опубликуйте вариант, проголосуйте со второго аккаунта и поменяйте даты от имени автора. Голос сохранится, а участник увидит предложение подтвердить его заново.

[Экран дашборда](images/) · [Структура данных о городе](../data/README.ru.md)

<br clear="both">

## Где искать результат подбора?

<a href="BACKEND-HANDOFF.md"><img align="left" width="350" src="art/cards/request.svg" alt="После ответа 202 клиент опрашивает задачу по идентификатору"></a>

Статус `202 Accepted` означает, что сервис принял задачу. Возьмите адрес из `Location` и проверьте состояние по нему. Сверьте ответ с [примерами JSON для C#](BACKEND-HANDOFF.md) и [контрактом HTTP](CONTRACT.md).

Если выдача неполная, найдите задачу в [кабинете](PORTAL.md). Проверьте [ограничения источников](EXTERNAL_APIS.md) и сравните результат со [сценариями подбора и сметы](SCENARIOS.md).

[Архитектура FastAPI](ARCHITECTURE.md) · [Исходники сервиса](../API/src/tripflow_api/) · [Снимки кабинета](images/api/)

<br clear="both">

## Как агент меняет одно поле?

<a href="../MCP/src/"><img align="right" width="350" src="art/cards/agent-write-ru.svg" alt="Агент читает карточку, объединяет поля и отправляет обновление"></a>

В [локальном демо MCP](../MCP/README.ru.md) попросите изменить только пожелания. Сравните даты и бюджет до и после. [Сервер MCP](../MCP/src/) читает карточку перед записью, чтобы сохранить остальные поля.

[Проверка на рабочем сайте](TEACHER.md) создаёт реальные записи. Для неё используйте отдельный аккаунт и [готовое задание](AGENT-PROMPT.md). Перед публикацией проверьте черновик в браузере.

<br clear="both">

## Как проект менялся

В [черновике требований](mvp-functional-requirements.md) есть идеи, которые остались на этапе обсуждения. В [истории проекта](history.md) собраны эксперименты и ссылки на их исходный код.

[Снимки сайта](images/) · [Кабинет API](images/api/) · [Векторные иллюстрации](art/)
