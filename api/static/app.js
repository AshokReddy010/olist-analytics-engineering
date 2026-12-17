// Olist Metrics Explorer: talks only to the JSON API in this same service.
"use strict";

const $ = (id) => document.getElementById(id);
const state = { metric: null, detail: null, chart: null, page: 0, pageSize: 12 };
const GRAIN_LABEL = { month: "Monthly", quarter: "Quarterly", year: "Yearly" };
const PALETTE = ["#1f5fbf", "#d1495b", "#2a9d8f", "#e9a03b", "#7b5ea7", "#5c8001", "#c2571a", "#3d7ea6"];

async function api(path) {
  const r = await fetch(path, { headers: { accept: "application/json" } });
  if (!r.ok) {
    let detail = r.statusText;
    try { detail = (await r.json()).detail || detail; } catch (_) { /* keep status text */ }
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return r.json();
}

// How to show a metric's numbers, from its name (rates as %, money as BRL).
function formatter(name) {
  if (/_rate$|growth/.test(name)) return (v) => (v == null ? "–" : (v * 100).toFixed(1) + "%");
  if (/revenue|order_value/.test(name)) {
    const f = new Intl.NumberFormat("en-US", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
    return (v) => (v == null ? "–" : f.format(v));
  }
  if (/score/.test(name)) return (v) => (v == null ? "–" : v.toFixed(2));
  if (/days/.test(name)) return (v) => (v == null ? "–" : v.toFixed(1) + " days");
  const f = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
  return (v) => (v == null ? "–" : f.format(v));
}

function periodLabel(iso, grain) {
  const d = new Date(iso + "T00:00:00");
  if (grain === "year") return String(d.getFullYear());
  if (grain === "quarter") return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

const prettyDim = (d) => d.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

// ---------- tabs ----------
document.querySelectorAll(".tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".tabs button").forEach((x) => x.setAttribute("aria-selected", x === b));
    document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.id !== "tab-" + b.dataset.tab));
    if (b.dataset.tab === "sellers" && !$("changed").children.length) loadChanged();
    if (b.dataset.tab === "funnel" && !$("funnel").children.length) loadFunnel();
  })
);

// ---------- metrics ----------
async function loadMetrics() {
  const [health, metrics] = await Promise.all([api("/api/health"), api("/api/metrics")]);
  $("build").textContent = `Data built ${health.built_at.replace("T", " ").replace("Z", " UTC")} · ` +
    `${health.metrics} metrics · API v${health.version}`;
  const groups = { orders: "Orders and customers", leads: "Seller acquisition" };
  const list = $("metric-list");
  for (const [model, title] of Object.entries(groups)) {
    const h = document.createElement("h3");
    h.textContent = title;
    list.append(h);
    metrics.filter((m) => m.semantic_model === model).forEach((m) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = m.label;
      b.dataset.name = m.name;
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => selectMetric(m.name));
      list.append(b);
    });
  }
  const fromHash = location.hash.slice(1);
  selectMetric(metrics.some((m) => m.name === fromHash) ? fromHash : "revenue");
}

async function selectMetric(name) {
  state.metric = name;
  document.querySelectorAll("#metric-list button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.name === name));
  history.replaceState(null, "", "#" + name);
  const d = await api(`/api/metrics/${encodeURIComponent(name)}`);
  state.detail = d;
  $("m-label").textContent = d.label;
  $("m-desc").textContent = d.description;
  $("m-type").textContent = d.type + " metric";
  $("m-sql").textContent = d.sql;
  const grain = $("grain");
  grain.innerHTML = d.grains.slice().sort((a, b) => ["month", "quarter", "year"].indexOf(a) - ["month", "quarter", "year"].indexOf(b))
    .map((g) => `<option value="${g}">${GRAIN_LABEL[g]}</option>`).join("");
  const dims = $("dimension");
  dims.innerHTML = `<option value="">No breakdown (total)</option>` +
    Object.keys(d.dimensions).map((k) => `<option value="${k}">${prettyDim(k)}</option>`).join("");
  await drawMetric();
}

async function drawMetric() {
  const grain = $("grain").value, dimension = $("dimension").value, name = state.metric;
  $("m-error").hidden = true;
  let data;
  try {
    data = await api(`/api/metrics/${encodeURIComponent(name)}/values?grain=${grain}&dimension=${encodeURIComponent(dimension)}`);
  } catch (e) {
    $("m-error").textContent = "Could not load this view: " + e.message;
    $("m-error").hidden = false;
    return;
  }
  const fmt = formatter(name);
  const periods = [...new Set(data.series.flatMap((s) => s.points.map((p) => p.period)))].sort();
  const datasets = data.series.map((s, i) => {
    const byPeriod = Object.fromEntries(s.points.map((p) => [p.period, p.value]));
    return {
      label: s.dimension_value || data.label,
      data: periods.map((p) => byPeriod[p] ?? null),
      borderColor: PALETTE[i % PALETTE.length],
      backgroundColor: PALETTE[i % PALETTE.length] + (dimension ? "" : "22"),
      fill: !dimension,
      tension: 0.25,
      pointRadius: grain === "month" ? 2 : 4,
      spanGaps: true,
    };
  });
  const style = getComputedStyle(document.documentElement);
  const ink = style.getPropertyValue("--muted").trim(), line = style.getPropertyValue("--line").trim();
  if (state.chart) state.chart.destroy();
  state.chart = new Chart($("chart"), {
    type: grain === "month" ? "line" : "bar",
    data: { labels: periods.map((p) => periodLabel(p, grain)), datasets },
    options: {
      maintainAspectRatio: false,
      animation: matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 250 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: !!dimension, position: "bottom", labels: { color: ink, boxWidth: 12 } },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt(c.parsed.y)}` } },
      },
      scales: {
        x: { ticks: { color: ink, maxRotation: 0, autoSkip: true }, grid: { display: false } },
        y: { ticks: { color: ink, callback: (v) => fmt(v) }, grid: { color: line }, beginAtZero: !/growth/.test(name) },
      },
    },
  });
  // headline: latest value of the total, or the number of groups shown
  if (!dimension && data.series[0]) {
    const pts = data.series[0].points.filter((p) => p.value != null);
    const last = pts[pts.length - 1];
    $("headline").innerHTML = last ? `<strong>${fmt(last.value)}</strong><span>${periodLabel(last.period, grain)}</span>` : "";
  } else {
    $("headline").innerHTML = `<strong>${data.series.length}</strong><span>largest groups shown</span>`;
  }
  // table
  const head = `<tr><th>Period</th>${data.series.map((s) => `<th>${escapeHtml(s.dimension_value || data.label)}</th>`).join("")}</tr>`;
  const body = periods.map((p) => `<tr><td>${periodLabel(p, grain)}</td>${datasets.map((d) =>
    `<td>${fmt(d.data[periods.indexOf(p)])}</td>`).join("")}</tr>`).join("");
  $("m-table").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
}

$("grain").addEventListener("change", drawMetric);
$("dimension").addEventListener("change", drawMetric);
$("copy-sql").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("m-sql").textContent);
    $("copy-sql").textContent = "Copied";
  } catch (_) {
    getSelection().selectAllChildren($("m-sql"));
    $("copy-sql").textContent = "Selected: press Ctrl+C";
  }
  setTimeout(() => ($("copy-sql").textContent = "Copy SQL"), 1800);
});

// ---------- sellers ----------
async function loadChanged() {
  const p = await api(`/api/sellers/changed?limit=${state.pageSize}&offset=${state.page * state.pageSize}`);
  $("changed").innerHTML = p.items.map((s) =>
    `<li><button type="button" data-id="${s.seller_id}"><span>${s.seller_id.slice(0, 12)}…</span>` +
    `<span class="move">${s.first_state} → ${s.current_state} · ${s.versions} versions</span></button></li>`).join("");
  $("changed").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => showSeller(b.dataset.id)));
  const pages = Math.ceil(p.total / state.pageSize);
  $("page-info").textContent = `Page ${state.page + 1} of ${pages} · ${p.total} sellers`;
  $("prev").disabled = state.page === 0;
  $("next").disabled = state.page + 1 >= pages;
}
$("prev").addEventListener("click", () => { state.page--; loadChanged(); });
$("next").addEventListener("click", () => { state.page++; loadChanged(); });

async function showSeller(id) {
  $("seller-id").value = id;
  const box = $("history");
  try {
    const h = await api(`/api/sellers/${encodeURIComponent(id)}/history`);
    const money = formatter("revenue");
    const day = (iso) => (iso.startsWith("1900") ? "the start" : iso.startsWith("9999") ? "now" : iso.slice(0, 10));
    box.innerHTML = `<div class="stats"><div><span>Orders</span>${h.order_count}</div>` +
      `<div><span>Revenue</span>${money(h.revenue)}</div><div><span>Versions</span>${h.versions.length}</div></div>` +
      `<ol class="timeline">${h.versions.map((v) =>
        `<li class="${v.is_current ? "current" : ""}"><div class="place">${escapeHtml(v.seller_city)}, ${v.seller_state}` +
        `${v.is_current ? " (current)" : ""}</div><div class="when">Version ${v.version}: valid from ${day(v.valid_from)} ` +
        `to ${day(v.valid_to)}</div></li>`).join("")}</ol>`;
  } catch (e) {
    box.innerHTML = `<p class="error">${escapeHtml(e.message)}</p>`;
  }
}
$("seller-form").addEventListener("submit", (ev) => { ev.preventDefault(); showSeller($("seller-id").value.trim()); });

// ---------- funnel ----------
async function loadFunnel() {
  const rows = await api("/api/funnel");
  const pct = formatter("lead_close_rate"), money = formatter("revenue"), n = formatter("leads");
  $("funnel").innerHTML = `<thead><tr><th>Channel</th><th>Leads</th><th>Signed</th><th>Close rate</th>` +
    `<th>Made a sale</th><th>Activation</th><th>Median days to close</th><th>Seller revenue</th></tr></thead><tbody>` +
    rows.map((r) => `<tr><td>${escapeHtml(r.origin.replace(/_/g, " "))}</td><td>${n(r.leads)}</td><td>${n(r.closed_deals)}</td>` +
      `<td>${pct(r.lead_to_close_rate)}</td><td>${n(r.activated_sellers)}</td><td>${pct(r.close_to_activation_rate)}</td>` +
      `<td>${r.median_days_to_close ?? "–"}</td><td>${money(r.revenue_from_channel)}</td></tr>`).join("") + "</tbody>";
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

loadMetrics().catch((e) => {
  $("build").textContent = "The API is not reachable: " + e.message;
});
