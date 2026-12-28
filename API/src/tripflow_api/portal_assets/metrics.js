import { element as el } from "./preference-view.js";

const get = id => document.getElementById("metric-" + id);
const number = n => n.toLocaleString("ru-RU");
const pct = (n, total) => total ? Math.round(n * 100 / total) + "%" : "—";
const time = ms => ms == null ? "—" : ms < 1000 ? number(ms) + " мс" : number(Math.round(ms / 10) / 100) + " с";
const kinds = { hotels: "Отели", attractions: "Места", budget: "Смета" };
const fields = { price: "Цена", address: "Адрес", coordinates: "Координаты", imageUrl: "Фото" };
const reasons = { failed: "Сбой", partial: "Частичный ответ", sparse: "Мало данных", few: "Мало вариантов", slow: "От 60 секунд" };
const date = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const tokens = s => !s.measured || (!s.reported && s.model) ? "—" : number(s.tokens) + (s.reported < s.model ? "+" : "");

function card(label, value, note) {
  const box = el("article", undefined, "panel kpi");
  box.append(el("span", label), el("strong", value), el("small", note));
  return box;
}

function traffic(history) {
  const step = history.length === 24 ? 1 : 24;
  const bins = [];
  for (let i = 0; i < history.length; i += step) {
    const rows = history.slice(i, i + step);
    const sum = column => rows.reduce((a, b) => a + b[column], 0);
    bins.push({ at: new Date(rows[0][0] * 1000), posts: sum(1), polls: sum(2), errors: sum(3) });
  }
  const total = field => bins.reduce((a, b) => a + b[field], 0);
  get("interval").textContent = step === 1 ? "По часам" : "По 24 часа";
  get("legend").replaceChildren(el("span", "Отправки · " + number(total("posts"))),
    el("span", "Опросы · " + number(total("polls"))));
  const chart = get("chart");
  chart.replaceChildren();
  const max = Math.max(...bins.map(b => b.posts + b.polls));
  if (!max) {
    chart.append(el("p", "За этот период запросов нет.", "empty"));
    return;
  }
  const plot = el("div", undefined, "plot");
  const scale = el("div", undefined, "scale");
  const labels = el("div", undefined, "axis");
  const top = Math.ceil(max / 4) * 4;
  for (let i = 4; i >= 0; i--) scale.append(el("span", number(top * i / 4)));
  bins.forEach((b, i) => {
    const bar = el("div", undefined, "bar");
    bar.tabIndex = 0;
    const hint = date.format(b.at) + " · Отправки " + b.posts + " · Опросы " + b.polls + " · Ошибки " + b.errors;
    bar.setAttribute("aria-label", hint);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 10 100");
    svg.setAttribute("preserveAspectRatio", "none");
    let y = 100;
    for (const amount of [b.posts, b.polls]) {
      const rect = document.createElementNS(svg.namespaceURI, "rect");
      const height = amount * 100 / top;
      y -= height;
      for (const [k, v] of Object.entries({ width: 10, height, y })) rect.setAttribute(k, v);
      svg.append(rect);
    }
    bar.append(svg, el("span", hint));
    plot.append(bar);
    if (step === 24 || i % 6 === 0 || i === 23) labels.append(el("span", b.at.toLocaleString("ru", step === 1 ?
      {hour: "2-digit", minute: "2-digit"} : {day: "2-digit", month: "2-digit"})));
  });
  chart.append(scale, plot, labels);
}

function renderSummary({ summary: s, groups, history }) {
  const requests = history.reduce((n, [, posts, polls]) => n + posts + polls, 0);
  const errors = history.reduce((n, row) => n + row[3], 0);
  get("cards").replaceChildren(
    card("Запросы к API", number(requests), "Ошибки HTTP · " + number(errors)),
    card("Среднее время", time(s.meanMs), "P95 · " + time(s.p95Ms)),
    card("Токены модели", tokens(s), "С отчётом · " + number(s.reported) + " из " + number(s.model) + " вызовов"),
    card("Выдано вариантов", pct(s.found, s.wanted), number(s.found) + " из " + number(s.wanted) + " запрошенных")
  );
  traffic(history);
  function renderFields() {
    const group = groups[get("category").value] || s;
    get("fields").replaceChildren(...Object.entries(fields).map(([field, title]) => {
      const row = el("div");
      const meter = el("progress");
      meter.max = group.found || 1;
      meter.value = group.fields[field];
      meter.setAttribute("aria-label", title);
      row.title = number(meter.value) + " из " + number(group.found);
      row.append(el("span", title), meter, el("strong", pct(meter.value, group.found)));
      return row;
    }));
  }
  get("category").onchange = renderFields;
  renderFields();
  get("coverage").textContent = "Замеры · " + number(s.measured) + " из " + number(s.tasks) + "   /   Из кэша · " + number(s.cached);
  const body = get("table").tBodies[0];
  body.replaceChildren();
  for (const [kind, g] of Object.entries(groups)) {
    const row = body.insertRow();
    const values = [kinds[kind], number(g.tasks), number(g.failed), time(g.freshMs), time(g.cachedMs),
      g.measured ? number(g.calls) : "—", tokens(g), g.wanted ? number(g.found) + " / " + number(g.wanted) : "—"];
    values.forEach((value, index) => {
      const cell = row.insertCell();
      cell.textContent = value;
      if (index) cell.dataset.title = get("table").tHead.rows[0].cells[index].textContent;
    });
  }
}

function eventRow(item) {
  const details = el("details", undefined, "event");
  const summary = el("summary");
  const title = el("div");
  title.append(el("strong", [item.city, item.country].filter(Boolean).join(" · ")),
    el("small", kinds[item.kind] + " · " + date.format(new Date(item.created * 1000))));
  const flags = el("div", undefined, "actions");
  for (const reason of item.reasons) flags.append(el("span", reasons[reason], "pill " + (reason === "failed" ? "bad" : "warn")));
  const figures = el("div");
  figures.append(el("strong", item.wanted ? item.found + " из " + item.wanted : kinds[item.kind]),
    el("small", time(item.ms) + (item.cached ? " · кэш" : "")));
  summary.append(title, flags, figures);
  const f = item.filters;
  const filters = ["Путешественники · " + f.travelers, "Бюджет · " + number(f.budget ?? 0) + " ₽"];
  if (f.start && f.end) filters.unshift([f.start, f.end].map(d => d.split("-").reverse().join(".")).join(" — "));
  if (f.limit != null) filters.push(f.limit === 0 ? "Только бесплатные" : "Лимит · " + number(f.limit) + " ₽");
  if (f.target != null) filters.push("Цель · " + number(f.target) + " ₽");
  if (f.refined) filters.push("С уточнением");
  if (f.preferences) filters.push("С пожеланиями");
  if (f.excluded) filters.push("Исключено · " + f.excluded);
  details.append(summary, el("p", filters.join("   /   ")));
  if (item.found) details.append(el("p", Object.entries(fields).map(([key, name]) =>
    name + " · " + item.fields[key] + "/" + item.found).join("   /   ")));
  if (item.ms != null) details.append(el("p", "Внешние вызовы · " + number(item.calls) + "   /   Токены · " + tokens({ ...item, measured: 1 })));
  if (item.error) details.append(el("code", item.error));
  details.append(el("code", (item.account ? "Аккаунт " + item.account + " · " : "") + item.taskId));
  return details;
}

export function setupMetrics(request) {
  let controller, offset = 0;
  function clearReport() {
    get("data").hidden = true;
    get("category").onchange = null;
    for (const id of ["cards", "events", "chart", "legend", "fields", "coverage", "count", "range"]) get(id).replaceChildren();
    get("table").tBodies[0].replaceChildren();
    get("city").replaceChildren(new Option("Все города", ""));
  }
  function reset() {
    controller?.abort();
    clearReport();
    get("caption").textContent = "";
    get("category").value = get("kind").value = get("reason").value = "";
    get("period").value = "24";
    offset = 0;
  }
  async function load(move = false) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    const params = new URLSearchParams({ hours: get("period").value, scope: get("scope").value, offset });
    for (const key of ["city", "kind", "reason"]) if (get(key).value) params.set(key, get(key).value);
    get("caption").textContent = "Обновление…";
    try {
      const { payload } = await request("/metrics?" + params, undefined, signal);
      if (signal.aborted) return;
      if (offset >= payload.total && offset) {
        offset = 0;
        return load(move);
      }
      renderSummary(payload);
      const currentCity = get("city").value;
      get("city").replaceChildren(new Option("Все города", ""),
        ...payload.cities.map(([city, count]) => new Option(city + " (" + count + ")", city)));
      if (currentCity) {
        if (!payload.cities.some(([city]) => city === currentCity)) get("city").add(new Option(currentCity, currentCity));
        get("city").value = currentCity;
      }
      get("events").replaceChildren(...(payload.events.length ? payload.events.map(eventRow) :
        [el("p", "По выбранным условиям отклонений нет.", "empty")]));
      get("count").textContent = number(payload.total);
      get("pages").hidden = payload.total <= 10;
      get("range").textContent = (offset + 1) + "–" + (offset + payload.events.length) + " из " + payload.total;
      get("prev").disabled = offset === 0;
      get("next").disabled = offset + 10 >= payload.total;
      get("data").hidden = false;
      get("caption").textContent = (payload.scope === "all" ? "Все аккаунты" : "Мой аккаунт") +
        " · Обновлено в " + new Date().toLocaleTimeString("ru");
      if (move) get("log").scrollIntoView({ block: "start" });
    } catch (error) {
      if (signal.aborted) return;
      clearReport();
      get("caption").textContent = "Не удалось обновить метрики. " + error.message;
    }
  }
  for (const key of ["city", "kind", "reason", "scope", "period"]) get(key).onchange = () => {
    offset = 0;
    if (key === "scope" || key === "period") clearReport();
    if (key === "kind" || key === "reason") get("city").value = "";
    load();
  };
  get("prev").onclick = () => { offset -= 10; load(true); };
  get("next").onclick = () => { offset += 10; load(true); };
  document.getElementById("refresh-metrics").onclick = () => load();
  return { reset, load, open(role) {
    reset();
    get("scope").hidden = role === "developer";
    get("scope").value = role === "developer" ? "mine" : "all";
    load();
  }};
}
