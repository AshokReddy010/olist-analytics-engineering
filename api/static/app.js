// Olist Analytics web app. Reads only the JSON API in this same service.
// Snapshot mode: when <html data-snapshot="data.json">, the same responses are read from that file instead, so the
// site can also be published as a static preview with no server.
"use strict";
{
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const SNAPSHOT = document.documentElement.dataset.snapshot;
  const cache = new Map();
  let snapshot = null;

  async function api(path) {
    if (cache.has(path)) return cache.get(path);
    let data;
    if (SNAPSHOT) {
      snapshot = snapshot || (await (await fetch(SNAPSHOT)).json());
      if (!(path in snapshot)) {
        throw new Error(path.includes("/sellers/")
          ? "This preview includes the sellers whose profile changed; the live API has all 3,095."
          : "Not included in this preview.");
      }
      data = snapshot[path];
    } else {
      const r = await fetch(path, { headers: { accept: "application/json" } });
      if (!r.ok) {
        let detail = r.statusText;
        try { detail = (await r.json()).detail || detail; } catch (_) { /* keep the status text */ }
        throw new Error(typeof detail === "string" ? detail : "Request failed");
      }
      data = await r.json();
    }
    cache.set(path, data);
    return data;
  }
  const values = (name, grain, dim = "") =>
    api(`/api/metrics/${name}/values?grain=${grain}&dimension=${encodeURIComponent(dim)}`);
  const points = (v) => (v.series[0] ? v.series[0].points : []);

  // ---------- formatting ----------
  const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  const brl = new Intl.NumberFormat("en-US", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const brlShort = (v) => (Math.abs(v) >= 1e6 ? "R$" + (v / 1e6).toFixed(2) + "M" : Math.abs(v) >= 1e3 ? "R$" + (v / 1e3).toFixed(0) + "k" : brl.format(v));
  function formatter(name, short = false) {
    if (/_rate$|growth/.test(name)) return (v) => (v == null ? "–" : (v * 100).toFixed(1) + "%");
    if (/revenue|order_value/.test(name)) return (v) => (v == null ? "–" : short ? brlShort(v) : brl.format(v));
    if (/score/.test(name)) return (v) => (v == null ? "–" : v.toFixed(2));
    if (/days/.test(name)) return (v) => (v == null ? "–" : v.toFixed(1) + " days");
    return (v) => (v == null ? "–" : nf0.format(v));
  }
  const month = (iso, style = "short") => new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: style, year: "numeric" });
  function periodLabel(iso, grain) {
    const d = new Date(iso + "T00:00:00");
    if (grain === "year") return String(d.getFullYear());
    if (grain === "quarter") return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
    return month(iso);
  }
  const pretty = (s) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  const palette = () => [css("--pink"), css("--series-2"), css("--teal"), css("--amber"), "#7b61ff", "#8fb7c4", "#c2185b", "#5c7c89"];

  function chartDefaults() {
    Chart.defaults.font.family = "Inter, system-ui, sans-serif";
    Chart.defaults.color = css("--muted");
    Chart.defaults.borderColor = css("--line");
    Chart.defaults.animation = matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 300 };
  }

  // ---------- router ----------
  const PAGES = ["overview", "metrics", "sellers", "funnel", "about"];
  const loaded = new Set();
  const loaders = { overview: loadOverview, metrics: loadMetrics, sellers: loadSellers, funnel: loadFunnel, about: () => {} };
  function route() {
    const page = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "overview";
    PAGES.forEach((p) => $("page-" + p).classList.toggle("on", p === page));
    document.querySelectorAll(".links a").forEach((a) => (a.getAttribute("href") === "#" + page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    document.title = page === "overview" ? "Olist Analytics" : `${pretty(page === "sellers" ? "seller history" : page === "funnel" ? "lead funnel" : page)} | Olist Analytics`;
    window.scrollTo({ top: 0 });
    if (!loaded.has(page)) {
      loaded.add(page);
      Promise.resolve(loaders[page]()).catch((e) => showError(page, e));
    }
  }
  function showError(page, e) {
    const target = { overview: "hero-lead", metrics: "m-error", sellers: "changed", funnel: "frows" }[page];
    if (target) { $(target).hidden = false; $(target).innerHTML = `<span class="error">Could not load this page: ${esc(e.message)}</span>`; }
  }
  addEventListener("hashchange", route);

  // ---------- overview ----------
  const charts = {};
  async function loadOverview() {
    const [health, late, review, revenue, orders, aovY, lateY, leads, closed] = await Promise.all([
      api("/api/health"), values("late_delivery_rate", "month"), values("average_review_score", "month"),
      values("revenue", "month"), values("orders", "month"), values("average_order_value", "year"),
      values("late_delivery_rate", "year"), values("leads", "month"), values("closed_leads", "month"),
    ]);
    $("pipe-values").textContent = nf0.format(health.metric_values);
    const L = points(late), R = points(review);
    drawHero(L, R);

    // the story, computed from the data
    const peak = L.reduce((a, b) => ((b.value ?? 0) > (a.value ?? 0) ? b : a));
    const reviewAt = (p) => (R.find((r) => r.period === p) || {}).value;
    const calm = L.filter((p) => p.value != null && p.value < 0.06).map((p) => reviewAt(p.period)).filter((v) => v != null);
    const calmAvg = calm.reduce((a, b) => a + b, 0) / calm.length;
    $("hero-lead").innerHTML = `In <strong>${month(peak.period, "long")}</strong>, <strong>${(peak.value * 100).toFixed(1)}%</strong> of delivered orders arrived late and the average review fell to <strong>${reviewAt(peak.period).toFixed(2)}</strong>, against <strong>${calmAvg.toFixed(2)}</strong> in the months when fewer than 6% were late.`;

    // headline figures
    const sumIn = (pts, y) => pts.filter((p) => p.period.startsWith(y) && +p.period.slice(5, 7) <= 8).reduce((a, p) => a + (p.value || 0), 0);
    const rev18 = sumIn(points(revenue), "2018"), rev17 = sumIn(points(revenue), "2017");
    const ord18 = sumIn(points(orders), "2018"), ord17 = sumIn(points(orders), "2017");
    const byYear = (v) => Object.fromEntries(points(v).map((p) => [p.period.slice(0, 4), p.value]));
    const aov = byYear(aovY), lt = byYear(lateY);
    const nLeads = points(leads).reduce((a, p) => a + p.value, 0), nClosed = points(closed).reduce((a, p) => a + p.value, 0);
    const pct = (a, b) => ((a - b) / b) * 100;
    const delta = (d, unit, goodWhenUp = true) => {
      const up = d >= 0, good = up === goodWhenUp;
      return `<span class="delta ${good ? "up" : "down"}">${up ? "+" : "−"}${Math.abs(d).toFixed(1)}${unit}</span>`;
    };
    const figs = [
      ["Revenue, Jan to Aug 2018", brlShort(rev18), `${delta(pct(rev18, rev17), "%")} on the same months of 2017`],
      ["Orders, Jan to Aug 2018", nf0.format(ord18), `${delta(pct(ord18, ord17), "%")} on the same months of 2017`],
      ["Average order value, 2018", brl.format(aov["2018"]), `${delta(pct(aov["2018"], aov["2017"]), "%")} on 2017`],
      ["Late deliveries, 2018", (lt["2018"] * 100).toFixed(1) + "%", `${delta((lt["2018"] - lt["2017"]) * 100, " pts", false)} on 2017`],
      ["Leads that signed as sellers", ((nClosed / nLeads) * 100).toFixed(1) + "%", `<span class="note">${nf0.format(nClosed)} of ${nf0.format(nLeads)} leads</span>`],
    ];
    $("figures").innerHTML = figs.map(([l, n, d]) => `<div><div class="label">${l}</div><div class="num">${n}</div>${d}</div>`).join("");

    // revenue sparkline on the metrics tile
    const rv = points(revenue).map((p) => p.value || 0), max = Math.max(...rv);
    const xy = rv.map((v, i) => `${(i / (rv.length - 1)) * 300},${66 - (v / max) * 60}`);
    $("spark-revenue").innerHTML = `<polygon points="0,70 ${xy.join(" ")} 300,70" fill="var(--pink-soft)"/>` +
      `<polyline points="${xy.join(" ")}" fill="none" stroke="var(--pink)" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`;
  }

  function drawHero(L, R) {
    chartDefaults();
    if (charts.hero) charts.hero.destroy();
    charts.hero = new Chart($("hero-chart"), {
      data: {
        labels: L.map((p) => month(p.period)),
        datasets: [
          { type: "bar", label: "Late deliveries", data: L.map((p) => p.value), yAxisID: "late", backgroundColor: css("--pink"), borderRadius: 4, order: 2 },
          { type: "line", label: "Average review", data: R.map((p) => p.value), yAxisID: "review", borderColor: css("--series-2"), backgroundColor: css("--series-2"), borderWidth: 2.5, pointRadius: 0, tension: 0, order: 1 },
        ],
      },
      options: {
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => c.datasetIndex === 0 ? `Late: ${(c.parsed.y * 100).toFixed(1)}%` : `Review: ${c.parsed.y.toFixed(2)}` } } },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } },
          late: { position: "left", beginAtZero: true, ticks: { callback: (v) => (v * 100).toFixed(0) + "%" } },
          review: { position: "right", min: 3.4, max: 4.5, grid: { display: false }, ticks: { callback: (v) => v.toFixed(1) } },
        },
      },
    });
  }

  // ---------- metrics ----------
  const state = { metric: null, detail: null, grain: "month", view: "chart", page: 0 };
  async function loadMetrics() {
    const metrics = await api("/api/metrics");
    const groups = { orders: "Orders and customers", leads: "Seller acquisition" };
    $("rail").innerHTML = Object.entries(groups).map(([model, title]) => `<h3>${title}</h3>` +
      metrics.filter((m) => m.semantic_model === model).map((m) =>
        `<button type="button" data-name="${esc(m.name)}" aria-pressed="false">${esc(m.label)}<small>${esc(m.type)}</small></button>`).join("")).join("");
    $("rail").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => selectMetric(b.dataset.name)));
    await selectMetric("revenue");
  }

  async function selectMetric(name) {
    state.metric = name;
    $("rail").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.name === name));
    const d = await api(`/api/metrics/${encodeURIComponent(name)}`);
    state.detail = d;
    $("m-label").textContent = d.label;
    $("m-desc").textContent = d.description;
    $("m-type").textContent = `${pretty(d.type)} metric`;
    $("m-sql").textContent = d.sql;
    const order = ["month", "quarter", "year"].filter((g) => d.grains.includes(g));
    if (!order.includes(state.grain)) state.grain = order[0];
    $("grain").innerHTML = order.map((g) => `<button type="button" data-grain="${g}" aria-pressed="${g === state.grain}">${pretty(g) + "ly"}</button>`).join("");
    $("grain").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { state.grain = b.dataset.grain; $("grain").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)); drawMetric(); }));
    $("dimension").innerHTML = `<option value="">Total, no breakdown</option>` + Object.keys(d.dimensions).map((k) => `<option value="${esc(k)}">${esc(pretty(k))}</option>`).join("");
    await drawMetric();
  }

  async function drawMetric() {
    const name = state.metric, grain = state.grain, dim = $("dimension").value;
    $("m-error").hidden = true;
    let data;
    try { data = await values(name, grain, dim); } catch (e) { $("m-error").textContent = "Could not load this view: " + e.message; $("m-error").hidden = false; return; }
    const fmt = formatter(name), fmtShort = formatter(name, true), colors = palette();
    const periods = [...new Set(data.series.flatMap((s) => s.points.map((p) => p.period)))].sort();
    const sets = data.series.map((s, i) => {
      const at = Object.fromEntries(s.points.map((p) => [p.period, p.value]));
      const c = colors[i % colors.length];
      return { label: s.dimension_value ? pretty(s.dimension_value) : data.label, data: periods.map((p) => at[p] ?? null), borderColor: c,
        backgroundColor: dim ? c : c + "26", fill: !dim && grain === "month", tension: 0, borderWidth: 2.5, pointRadius: grain === "month" ? 0 : 3,
        pointHoverRadius: 5, borderRadius: 6, spanGaps: true };
    });
    chartDefaults();
    if (charts.metric) charts.metric.destroy();
    charts.metric = new Chart($("m-chart"), {
      type: grain === "month" ? "line" : "bar",
      data: { labels: periods.map((p) => periodLabel(p, grain)), datasets: sets },
      options: {
        maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: !!dim, position: "bottom", labels: { boxWidth: 12, boxHeight: 12, useBorderRadius: true, borderRadius: 3 } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt(c.parsed.y)}` } } },
        scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
          y: { beginAtZero: !/growth/.test(name), ticks: { callback: (v) => fmtShort(v) } } },
      },
    });
    // headline: the latest value and its change on the period before
    if (!dim && data.series[0]) {
      const pts = data.series[0].points.filter((p) => p.value != null), last = pts[pts.length - 1], prev = pts[pts.length - 2];
      let change = "";
      if (prev && prev.value) {
        const rate = /_rate$|growth/.test(name), d = rate ? (last.value - prev.value) * 100 : ((last.value - prev.value) / Math.abs(prev.value)) * 100;
        change = `<span class="delta ${d >= 0 ? "up" : "down"}">${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}${rate ? " pts" : "%"}</span> <span class="note">on ${periodLabel(prev.period, grain)}</span>`;
      }
      $("m-big").innerHTML = `<div class="note">${periodLabel(last.period, grain)}</div><div class="num">${fmt(last.value)}</div>${change}`;
    } else {
      $("m-big").innerHTML = `<div class="note">Showing</div><div class="num">${data.series.length}</div><span class="note">largest groups by volume</span>`;
    }
    $("m-table").innerHTML = `<thead><tr><th>Period</th>${sets.map((s) => `<th>${esc(s.label)}</th>`).join("")}</tr></thead><tbody>` +
      periods.map((p, i) => `<tr><td>${periodLabel(p, grain)}</td>${sets.map((s) => `<td>${fmt(s.data[i])}</td>`).join("")}</tr>`).join("") + "</tbody>";
  }

  $("dimension").addEventListener("change", drawMetric);
  $("views").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    state.view = b.dataset.view;
    $("views").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    document.querySelectorAll("[data-v]").forEach((el) => (el.hidden = el.dataset.v !== state.view));
  }));
  $("copy-sql").addEventListener("click", async () => {
    const b = $("copy-sql");
    try { await navigator.clipboard.writeText($("m-sql").textContent); b.textContent = "Copied"; }
    catch (_) { getSelection().selectAllChildren($("m-sql")); b.textContent = "Selected, press Ctrl+C"; }
    setTimeout(() => (b.textContent = "Copy SQL"), 1800);
  });

  // ---------- sellers ----------
  const PAGE = 12;
  async function loadSellers() { await listSellers(); }
  async function listSellers() {
    const p = await api(`/api/sellers/changed?limit=${PAGE}&offset=${state.page * PAGE}`);
    $("changed").innerHTML = p.items.map((s) => `<button type="button" data-id="${esc(s.seller_id)}" aria-pressed="false">
      <span class="avatar">${esc(s.current_state)}</span>
      <span><span class="route">${esc(s.first_state)} <b>to</b> ${esc(s.current_state)}</span><br><code>${esc(s.seller_id.slice(0, 16))}…</code></span>
      <span class="chip">${s.versions} versions</span></button>`).join("");
    $("changed").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => showSeller(b.dataset.id)));
    const pages = Math.ceil(p.total / PAGE);
    $("page-info").textContent = `${state.page + 1} of ${pages}`;
    $("prev").disabled = state.page === 0;
    $("next").disabled = state.page + 1 >= pages;
    if (p.items[0] && state.page === 0 && !$("seller").dataset.id) showSeller(p.items[0].seller_id);
  }
  $("prev").addEventListener("click", () => { state.page--; listSellers(); });
  $("next").addEventListener("click", () => { state.page++; listSellers(); });
  $("lookup").addEventListener("submit", (e) => { e.preventDefault(); showSeller($("seller-id").value.trim()); });

  async function showSeller(id) {
    const box = $("seller");
    box.dataset.id = id;
    $("changed").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.id === id));
    let h;
    try { h = await api(`/api/sellers/${encodeURIComponent(id)}/history`); }
    catch (e) { box.innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
    const start = Date.parse("2016-01-01"), end = Date.parse("2019-01-01"), span = end - start;
    const clamp = (iso) => Math.min(end, Math.max(start, Date.parse(iso)));
    const colors = [css("--teal"), css("--pink"), css("--series-2"), css("--amber")];
    const day = (iso) => (iso.startsWith("1900") ? "the beginning" : iso.startsWith("9999") ? "today" : new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" }));
    const segs = h.versions.map((v, i) => {
      const a = clamp(v.valid_from), b = clamp(v.valid_to);
      return `<div class="seg-v" style="left:${((a - start) / span) * 100}%;width:${((b - a) / span) * 100}%;background:${colors[i % colors.length]};color:${i === 2 ? "var(--ground)" : "#fff"}" title="${esc(v.seller_city)}, ${esc(v.seller_state)}">${esc(v.seller_state)}</div>`;
    }).join("");
    box.innerHTML = `<span class="chip pink">Seller</span>
      <h2 style="margin-top:10px;word-break:break-all;font-size:1.35rem">${esc(h.seller_id)}</h2>
      <div class="stats"><div><span class="num">${nf0.format(h.order_count)}</span><span>orders</span></div>
        <div><span class="num">${brlShort(h.revenue)}</span><span>revenue</span></div>
        <div><span class="num">${h.versions.length}</span><span>versions</span></div></div>
      <h3>Where they were, over time</h3>
      <div class="gantt"><div class="track">${segs}</div><div class="axis"><span>2016</span><span>2017</span><span>2018</span><span>2019</span></div></div>
      <ul class="versions">${h.versions.map((v, i) => `<li class="${v.is_current ? "now" : ""}"><span class="dot" style="background:${colors[i % colors.length]}"></span>
        <span><strong>${esc(v.seller_city)}, ${esc(v.seller_state)}</strong><br><span class="when">Version ${v.version}: from ${day(v.valid_from)} to ${day(v.valid_to)}</span></span>
        ${v.is_current ? '<span class="chip pink">Current</span>' : '<span class="chip">Closed</span>'}</li>`).join("")}</ul>`;
  }

  // ---------- funnel ----------
  let funnelRows = [];
  async function loadFunnel() {
    funnelRows = await api("/api/funnel");
    const sum = (k) => funnelRows.reduce((a, r) => a + r[k], 0);
    const named = funnelRows.filter((r) => r.origin !== "unknown" && r.leads >= 400).sort((a, b) => b.lead_to_close_rate - a.lead_to_close_rate)[0];
    const unknown = funnelRows.find((r) => r.origin === "unknown");
    const pctOf = (r) => (r * 100).toFixed(1) + "%";
    $("callouts").innerHTML = [
      ["From lead to first sale", `${nf0.format(sum("leads"))}`, `leads became <strong>${nf0.format(sum("closed_deals"))}</strong> signed sellers, and <strong>${nf0.format(sum("activated_sellers"))}</strong> of them made a sale.`],
      ["Best named channel", pctOf(named.lead_to_close_rate), `of ${pretty(named.origin).toLowerCase()} leads signed, the best of the channels with 400 or more leads.`],
      ["Untracked leads close best", unknown ? pctOf(unknown.lead_to_close_rate) : "–", "of leads with no recorded origin signed: fixing the tracking would show where they really come from."],
    ].map(([t, n, d]) => `<div class="card"><span class="note">${t}</span><span class="num">${n}</span><p class="muted" style="margin:0">${d}</p></div>`).join("");
    drawFunnel("leads");
  }
  function drawFunnel(key) {
    const rows = [...funnelRows].sort((a, b) => b[key] - a[key]);
    const max = Math.max(...funnelRows.map((r) => r.leads));
    const w = (n) => ((n / max) * 100).toFixed(2) + "%";
    $("frows").innerHTML = rows.map((r) => `<div class="frow">
      <div class="name">${esc(r.origin.replace(/_/g, " "))}<small>${nf0.format(r.leads)} leads, ${brlShort(r.revenue_from_channel)} seller revenue</small></div>
      <div class="fbar" role="img" aria-label="${nf0.format(r.leads)} leads, ${r.closed_deals} signed, ${r.activated_sellers} made a sale">
        <span class="leads" style="width:${w(r.leads)}"></span><span class="signed" style="width:${w(r.closed_deals)}"></span><span class="sold" style="width:${w(r.activated_sellers)}"></span></div>
      <div class="pct">${(r.lead_to_close_rate * 100).toFixed(1)}%<small>signed</small></div>
      <div class="pct">${r.close_to_activation_rate == null ? "–" : (r.close_to_activation_rate * 100).toFixed(0) + "%"}<small>then sold</small></div></div>`).join("");
  }
  $("fsort").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    $("fsort").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    drawFunnel(b.dataset.sort);
  }));

  // ---------- theme changes redraw the charts in the new colours ----------
  const redraw = () => { if (charts.metric) drawMetric(); if (charts.hero) loadOverview(); };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redraw);
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  if (SNAPSHOT) document.querySelectorAll("[data-docs]").forEach((a) => { a.href = "https://github.com/AshokReddy010/olist-analytics-engineering#semantic-layer-and-api"; a.textContent = a.textContent.replace("Try the API", "API reference"); });
  api("/api/health").then((h) => {
    $("build").textContent = `Data built ${h.built_at.slice(0, 10)}. ${h.metrics} metrics, ${nf0.format(h.metric_values)} values, API v${h.version}.`;
  }).catch(() => { $("build").textContent = "The API is not reachable right now."; });
  route();
}
