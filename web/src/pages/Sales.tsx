import { useCallback, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { client, unwrap } from "@/api/client";
import type { Schema } from "@/api/types";
import { Chart } from "@/components/Chart";
import { DataTable } from "@/components/DataTable";
import { Async, ExportButton, Facts, PageHead, Panel, Seg } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { query, useFilters } from "@/lib/filters";
import { STATE_NAME } from "@/lib/brazil";
import { change, count, label, money, pct, score } from "@/lib/format";

type Grain = "day" | "week" | "month" | "quarter";
type By = "none" | "category" | "state" | "payment_type";
type Measure = "revenue" | "orders";

const BY_OPTIONS: { value: By; label: string }[] = [
  { value: "none", label: "Total" }, { value: "category", label: "Category" }, { value: "state", label: "State" }, { value: "payment_type", label: "Payment" },
];
const groupName = (by: By, g: string) => (by === "state" ? `${g} · ${STATE_NAME[g] ?? g}` : label(g));

function periodLabel(iso: string, grain: Grain): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (grain === "quarter") return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
  if (grain === "month") return d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
  return d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });
}

const col = createColumnHelper<Schema<"Breakdown">>();

export default function Sales() {
  const { filters } = useFilters();
  const q = query(filters);
  const [grain, setGrain] = useState<Grain>("month");
  const [by, setBy] = useState<By>("category");
  const [measure, setMeasure] = useState<Measure>("revenue");
  const [showAll, setShowAll] = useState(false);
  const [periods, setPeriods] = useState({ a_start: "2017-01-01", a_end: "2017-06-30", b_start: "2018-01-01", b_end: "2018-06-30" });

  const ts = useQuery({ queryKey: ["ts", q, grain, by], queryFn: () => unwrap(client.GET("/api/sales/timeseries", { params: { query: { ...q, grain, by, top: 6 } } })) });
  const breakdown = useQuery({ queryKey: ["breakdown", by === "none" ? "category" : by, q], queryFn: () => unwrap(client.GET("/api/sales/breakdown", { params: { query: { ...q, by: by === "none" ? "category" : by, limit: 30 } } })) });
  const cmp = useQuery({ queryKey: ["compare", periods], queryFn: () => unwrap(client.GET("/api/sales/compare", { params: { query: periods } })) });

  const series = useMemo(() => {
    const rows = ts.data ?? [];
    const periodsList = [...new Set(rows.map((r) => r.period))].sort();
    const groups = [...new Set(rows.map((r) => r.group))].sort((x, y) => (x === "other" ? 1 : y === "other" ? -1 : 0));
    const index = new Map(rows.map((r) => [`${r.group}|${r.period}`, r]));
    return { periodsList, groups: groups.map((g) => ({ g, values: periodsList.map((p) => index.get(`${g}|${p}`)?.[measure] ?? 0) })) };
  }, [ts.data, measure]);

  const tsChart = useCallback((t: ChartTokens): EChartsOption => {
    const fmt = (v: unknown) => (measure === "revenue" ? money(v as number) : count(v as number));
    const stacked = by !== "none";
    return {
      legend: { top: 0, left: 0, type: "scroll", textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      tooltip: { trigger: "axis", valueFormatter: fmt },
      grid: { left: 8, right: 16, top: 36, bottom: grain === "day" ? 40 : 8, containLabel: true },
      xAxis: { type: "category", data: series.periodsList.map((p) => periodLabel(p, grain)), ...axis(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => (measure === "revenue" ? money(v) : count(v)) } },
      ...(grain === "day" ? { dataZoom: [{ type: "inside" }, { type: "slider", height: 18, bottom: 6 }] } : {}),
      series: series.groups.map(({ g, values }, i) => ({
        name: groupName(by, g), type: stacked ? "bar" : "line", stack: stacked ? "total" : undefined, data: values,
        barMaxWidth: 34, symbol: "none", smooth: 0.2, areaStyle: stacked ? undefined : { opacity: 0.08 },
        itemStyle: { color: g === "other" ? t.axis : t.series[i % t.series.length], opacity: g === "other" ? 0.45 : 1 }, lineStyle: { width: 2 },
        emphasis: { focus: "series" },
      })),
    };
  }, [series, by, grain, measure]);

  const cmpChart = useCallback((t: ChartTokens): EChartsOption => {
    const rows = [...(cmp.data?.by_category ?? [])].reverse();
    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => money(v as number) },
      grid: { left: 8, right: 24, top: 4, bottom: 4, containLabel: true },
      xAxis: { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => money(v) } },
      yAxis: { type: "category", data: rows.map((r) => label(String(r.category))), ...axis(t), splitLine: { show: false } },
      series: [{ type: "bar", barMaxWidth: 14, data: rows.map((r) => ({ value: Number(r.change), itemStyle: { color: Number(r.change) >= 0 ? t.series[0] : t.signal, borderRadius: 2 } })) }],
    };
  }, [cmp.data]);

  const maxShare = Math.max(0.0001, ...(breakdown.data ?? []).map((r) => r.share));
  const columns = useMemo(() => [
    col.accessor("group", { header: by === "state" ? "State" : by === "payment_type" ? "Payment type" : "Category", cell: (c) => groupName(by === "none" ? "category" : by, c.getValue()) }),
    col.accessor("revenue", { header: "Revenue", cell: (c) => money(c.getValue()), meta: { numeric: true } }),
    col.accessor("share", { header: "Share", meta: { numeric: true }, cell: (c) => (
      <span className="bar-cell"><i style={{ width: `${Math.max(2, (c.getValue() / maxShare) * 90)}px` }} />{pct(c.getValue())}</span>) }),
    col.accessor("orders", { header: "Orders", cell: (c) => count(c.getValue()), meta: { numeric: true } }),
    col.accessor("aov", { header: "Avg order", cell: (c) => money(c.getValue()), meta: { numeric: true } }),
  ], [by, maxShare]);

  const a = cmp.data?.a as Record<string, number | null> | undefined;
  const b = cmp.data?.b as Record<string, number | null> | undefined;
  const rel = (k: string) => (a?.[k] && b?.[k] != null ? (b[k]! - a[k]!) / a[k]! : null);

  return (
    <>
      <PageHead title="Sales" lede="Revenue and orders over time, split the way you need, plus a side-by-side comparison of any two periods." />
      <Panel title={`${measure === "revenue" ? "Revenue" : "Orders"} by ${grain}${by === "none" ? "" : `, split by ${BY_OPTIONS.find((o) => o.value === by)!.label.toLowerCase()}`}`}
        sub={by === "none" ? "All orders except cancelled ones." : "The six largest groups; everything else is combined as “other”."}
        actions={<>
          <Seg label="Measure" value={measure} onChange={setMeasure} options={[{ value: "revenue", label: "Revenue" }, { value: "orders", label: "Orders" }]} />
          <Seg label="Time grain" value={grain} onChange={setGrain} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "quarter", label: "Quarter" }]} />
          <Seg label="Split by" value={by} onChange={setBy} options={BY_OPTIONS} />
        </>}>
        <Async q={ts} height={360} empty={(d) => d.length === 0}>{() => <Chart option={tsChart} height={360} label={`${measure} by ${grain}`} />}</Async>
      </Panel>

      <Panel flush title={`Breakdown by ${by === "state" ? "state" : by === "payment_type" ? "payment type" : "category"}`} sub="Sorted by revenue; click a header to sort."
        actions={<ExportButton name={`sales-by-${by}`} rows={breakdown.data as Record<string, unknown>[] | undefined} />}>
        <Async q={breakdown} height={300} empty={(d) => d.length === 0}>{(rows) => (
          <>
            <DataTable data={showAll ? rows : rows.slice(0, 12)} columns={columns} caption="Sales breakdown" />
            {rows.length > 12 && (
              <div className="pager"><span>{showAll ? `All ${rows.length}` : `Top 12 of ${rows.length}`}</span>
                <button type="button" className="btn" onClick={() => setShowAll((v) => !v)}>{showAll ? "Show top 12" : "Show all"}</button></div>
            )}
          </>
        )}</Async>
      </Panel>

      <Panel title="Compare two periods" sub="Whole marketplace; the global filters do not apply here."
        actions={<form className="filters" onSubmit={(e) => e.preventDefault()}>
          {(["a", "b"] as const).map((k) => (
            <div className="field" key={k}>
              <label htmlFor={`${k}-s`}>{k.toUpperCase()}</label>
              <input id={`${k}-s`} type="date" min="2016-09-01" max="2018-08-31" value={periods[`${k}_start`]} onChange={(e) => e.target.value && setPeriods((p) => ({ ...p, [`${k}_start`]: e.target.value }))} aria-label={`Period ${k.toUpperCase()} start`} />
              <span className="muted">to</span>
              <input type="date" min="2016-09-01" max="2018-08-31" value={periods[`${k}_end`]} onChange={(e) => e.target.value && setPeriods((p) => ({ ...p, [`${k}_end`]: e.target.value }))} aria-label={`Period ${k.toUpperCase()} end`} />
            </div>
          ))}
        </form>}>
        <Async q={cmp} height={320}>{() => (
          <div className="grid g-side-main" style={{ alignItems: "start" }}>
            <Facts items={[
              ["Revenue A → B", <>{money(a?.revenue)} → {money(b?.revenue)} <span className="muted">({change(rel("revenue"), "relative")})</span></>],
              ["Orders A → B", <>{count(a?.orders)} → {count(b?.orders)} <span className="muted">({change(rel("orders"), "relative")})</span></>],
              ["Average order A → B", <>{money(a?.aov)} → {money(b?.aov)}</>],
              ["Average review A → B", <>{score(a?.avg_review)} → {score(b?.avg_review)}</>],
              ["Late deliveries A → B", <>{pct(a?.late_rate)} → {pct(b?.late_rate)}</>],
            ]} />
            <div>
              <h3 style={{ marginBottom: 8 }}>Categories that moved most (revenue B − A)</h3>
              <Chart option={cmpChart} height={300} label="Change in revenue by category between the two periods" />
            </div>
          </div>
        )}</Async>
      </Panel>
    </>
  );
}
