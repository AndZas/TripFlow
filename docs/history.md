# TripFlow · From prototypes to production code

[Project](../README.md) · [Technical guides](README.md) · [FastAPI](../API/README.md)

The prototype workspaces and raw survey outputs are preserved in [revision 89244c1](https://github.com/AndZas/TripFlow/tree/89244c13318d0f052bc3e05c5d1bf0cfbe0eefad/API). Use that revision when reproducing an old experiment. Today's API reads the [city and rate files](../data/README.md) directly.

| Question | Historical evidence | Where it led |
|---|---|---|
| Can a model interpret an itinerary? | [LM Studio](https://github.com/AndZas/TripFlow/commit/723dad1) and [DeepSeek experiments](https://github.com/AndZas/TripFlow/commit/b2c3b9b) | [Preference checks](../API/src/tripflow_api/preference_numbers.py) separate a nightly rate from a group total. |
| Does a hotel listing prove the room price? | [Provider survey](https://github.com/AndZas/TripFlow/blob/89244c13318d0f052bc3e05c5d1bf0cfbe0eefad/API/docs/research/data-source-survey/README.md) | [Evidence checks](../API/src/tripflow_api/hotel_evidence.py) assess room type, dates and price independently of coordinates. |
| Can we estimate daily expenses? | [Regional coverage](https://github.com/AndZas/TripFlow/tree/89244c13318d0f052bc3e05c5d1bf0cfbe0eefad/API/research) | [Budget logic](../API/src/tripflow_api/budget.py) calculates whole rubles from quantities and rates. |
| How can a client survive slow searches? | [PostgreSQL and polling](https://github.com/AndZas/TripFlow/commit/5df536a) and [recovery after database errors](https://github.com/AndZas/TripFlow/commit/b632c16) | [Worker](../Backend/src/PythonTaskWorker.cs) resumes pending work and the card version protects newer choices. |

[Experiment code](https://github.com/AndZas/TripFlow/tree/89244c13318d0f052bc3e05c5d1bf0cfbe0eefad/API/experiments) · [Original demo](https://github.com/AndZas/TripFlow/tree/89244c13318d0f052bc3e05c5d1bf0cfbe0eefad/API/demo) · [Stage reports](https://github.com/AndZas/TripFlow/tree/89244c13318d0f052bc3e05c5d1bf0cfbe0eefad/API/docs) · [Early requirements](mvp-functional-requirements.md)

## Как читать архив

В версии `89244c1` сохранены стенды, данные прогонов и старое демо. Команда проверяла три вопроса. Как отличить пожелания от ограничений бюджета? Достаточно ли сведений из каталога, чтобы назвать цену? Как вернуть результат, если клиент закрыл страницу? Рабочие решения описаны в [руководстве FastAPI](../API/README.ru.md), [справочнике ставок](../data/README.ru.md) и [руководстве C#](../Backend/README.ru.md). Старые форматы запросов относятся к соответствующим версиям стендов.
