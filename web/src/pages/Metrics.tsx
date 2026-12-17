import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { client, unwrap } from "@/api/client";
import { Chart } from "@/components/Chart";
import { Async, Badge, PageHead, Panel, Seg } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { count, label, money, month, pct, score } from "@/lib/format";

type Grain = "month" | "quarter" | "year";

function fmtFor(name: string): (v: number) => string {
  if (/rate|share/.test(name)) return (v) => pct(v);
  if (/review_score/.test(name)) return (v) => score(v);
  if (/revenue|value|aov/.test(name)) return (v) => money(v);
  return (v) => count(Math.round(v));
}

export default function Metrics() {
  const [params, setParams] = useSearchParams();
  const list = useQuery({ queryKey: ["metrics"], queryFn: () => unwrap(client.GET("/api/metrics")) });
  const name = params.get("metric") ?? list.data?.[0]?.name;
  const [grain, setGrain] = useState<Grain>("month");
  const [dimension, setDimension] = useState("");
  const [copied, setCopied] = useState(false);
  const detail = useQuery({ queryKey: ["metric", name], enabled: !!name, queryFn: () => unwrap(client.GET("/api/metrics/{name}", { params: { path: { name: name! } } })) });
  const values = useQuery({ queryKey: ["metric-values", name, grain, dimension], enabled: !!name,
    queryFn: () => unwrap(client.GET("/api/metrics/{name}/values", { params: { path: { name: name! }, query: { grain, dimension } } })) });

  const select = (n: string) => { setDimension(""); setGrain("month"); setParams((p) => { const x = new URLSearchParams(p); x.set("metric", n); return x; }); };
  const fmt = useMemo(() => fmtFor(name ?? ""), [name]);

  const chart = useCallback((t: ChartTokens): EChartsOption => {
    const series = values.data?.series ?? [];
    const periods = [...new Set(series.flatMap((s) => s.points.map((p) => String(p.period))))].sort();
    const lbl = (p: string) => (grain === "year" ? p.slice(0, 4) : grain === "quarter" ? `Q${Math.floor(Number(p.slice(5, 7)) / 3) + 1} ${p.slice(0, 4)}` : month(p));
    return {
      tooltip: { trigger: "axis", valueFormatter: (v) => (v == null ? "–" : fmt(v as number)) },
      legend: series.length > 1 ? { top: 0, type: "scroll", textStyle: { color: t.fg2 } } : undefined,
      grid: { left: 8, right: 16, top: series.length > 1 ? 32 : 12, bottom: 8, containLabel: true },
      xAxis: { type: "category", data: periods.map(lbl), ...axis(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => fmt(v) } },
      series: series.map((s, i) => ({ name: s.dimension_value ? label(s.dimension_value) : (values.data?.label ?? ""), type: "line", smooth: 0.2, symbolSize: 4,
        itemStyle: { color: t.series[i % t.series.length] }, data: periods.map((p) => s.points.find((x) => String(x.period) === p)?.value ?? null) })),
    };
  }, [values.data, grain, fmt]);

  const d = detail.data;
  const dims = Object.keys((d?.dimensions as Record<string, string[]> | undefined) ?? {});

  return (
    <>
      <PageHead title="Metrics catalog" lede="Every number in this app is defined once, in the dbt semantic layer (MetricFlow), and the API serves the values it computed. Pick a metric to see its definition, the SQL MetricFlow generated for it, and its values." />
      <div className="grid g-side-main" style={{ alignItems: "start" }}>
        <Panel flush title={list.data ? `${list.data.length} metrics` : "Metrics"}>
          <Async q={list} height={500}>{(rows) => (
            <ul style={{ listStyle: "none", margin: 0, padding: 8, display: "grid", gap: 2 }}>
              {rows.map((m) => (
                <li key={m.name}>
                  <button type="button" onClick={() => select(m.name)} aria-current={m.name === name ? "true" : undefined}
                    style={{ all: "unset", boxSizing: "border-box", width: "100%", cursor: "pointer", padding: "8px 10px", borderRadius: 8, display: "grid", gap: 2, background: m.name === name ? "var(--accent-soft)" : undefined }}>
                    <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong style={{ fontWeight: 500 }}>{m.label}</strong><Badge tone="neutral">{m.type}</Badge></span>
                    <span className="muted small">{m.name} · {m.semantic_model}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}</Async>
        </Panel>
        <div className="grid">
          <Panel title={d?.label ?? "…"} sub={d?.description}
            actions={<>
              <Seg label="Grain" value={grain} onChange={setGrain} options={((d?.grains as Grain[] | undefined) ?? ["month"]).map((g) => ({ value: g, label: label(g) }))} />
              {dims.length > 0 && <div className="field"><label htmlFor="m-dim">Split by</label><select id="m-dim" value={dimension} onChange={(e) => setDimension(e.target.value)}><option value="">Nothing</option>{dims.map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></div>}
            </>}>
            <Async q={values} height={320} empty={(v) => v.series.length === 0}>{() => <Chart option={chart} height={320} label={`${d?.label ?? "Metric"} by ${grain}`} />}</Async>
          </Panel>
          <Panel title="Generated SQL" sub="What MetricFlow compiles the definition to, against the dbt models."
            actions={d?.sql ? <button type="button" className="btn ghost" onClick={() => { navigator.clipboard?.writeText(String(d.sql)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); }}><Copy aria-hidden />{copied ? "Copied" : "Copy"}</button> : undefined}>
            <Async q={detail} height={200}>{(x) => <pre className="sql" tabIndex={0} aria-label="Generated SQL">{String(x.sql ?? "No SQL recorded for this metric.")}</pre>}</Async>
          </Panel>
        </div>
      </div>
    </>
  );
}
