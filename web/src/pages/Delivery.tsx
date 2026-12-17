import { useCallback, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { client, unwrap } from "@/api/client";
import type { Schema } from "@/api/types";
import { BrazilMap } from "@/components/BrazilMap";
import { Chart } from "@/components/Chart";
import { DataTable } from "@/components/DataTable";
import { Async, ExportButton, PageHead, Panel, Seg } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { STATE_NAME } from "@/lib/brazil";
import { query, useFilters } from "@/lib/filters";
import { count, days, month, pct, score } from "@/lib/format";
import { AMBER, STEEL } from "@/lib/scale";

type MapMetric = "avg_days" | "late_rate" | "avg_review" | "freight_share";
const METRICS: Record<MapMetric, { label: string; fmt: (v: number) => string; color: (t: number) => string; legend: [string, string] }> = {
  avg_days: { label: "Days", fmt: (v) => v.toFixed(1), color: STEEL, legend: ["faster", "slower"] },
  late_rate: { label: "Late", fmt: (v) => pct(v, 0), color: AMBER, legend: ["fewer late", "more late"] },
  avg_review: { label: "Review", fmt: (v) => v.toFixed(2), color: (t) => STEEL(1 - t), legend: ["lower", "higher"] },
  freight_share: { label: "Freight share", fmt: (v) => pct(v, 0), color: AMBER, legend: ["cheaper", "dearer"] },
};
const col = createColumnHelper<Schema<"StateRow">>();

export default function Delivery() {
  const { filters, set } = useFilters();
  const q = query(filters);
  const qNoState = query({ ...filters, state: undefined });
  const [metric, setMetric] = useState<MapMetric>("avg_days");
  const states = useQuery({ queryKey: ["dstates", qNoState], queryFn: () => unwrap(client.GET("/api/delivery/states", { params: { query: qNoState } })) });
  const routes = useQuery({ queryKey: ["routes", qNoState], queryFn: () => unwrap(client.GET("/api/delivery/routes", { params: { query: { ...qNoState, min_orders: 20 } } })) });
  const promise = useQuery({ queryKey: ["promise", q], queryFn: () => unwrap(client.GET("/api/delivery/promise", { params: { query: q } })) });
  const stages = useQuery({ queryKey: ["stages", q], queryFn: () => unwrap(client.GET("/api/delivery/stages", { params: { query: q } })) });

  const m = METRICS[metric];
  const values = useMemo(() => Object.fromEntries((states.data ?? []).map((s) => [s.state, s[metric]])), [states.data, metric]);

  const promiseChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = promise.data ?? [];
    return {
      tooltip: { trigger: "axis" },
      legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      xAxis: { type: "category", name: "days after the promised date", nameLocation: "middle", nameGap: 26, nameTextStyle: { color: t.axis },
        data: d.map((b) => (b.delta_days === -30 ? "≤−30" : b.delta_days === 30 ? "≥30" : String(b.delta_days))), ...axis(t), splitLine: { show: false } },
      yAxis: [{ type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => `${Math.round(v * 100)}%` } },
        { type: "value", min: 1, max: 5, ...axis(t), splitLine: { show: false } }],
      series: [
        { name: "Share of orders", type: "bar", barCategoryGap: "15%", data: d.map((b) => ({ value: b.share, itemStyle: { color: b.delta_days > 0 ? t.signal : t.series[0] } })), tooltip: { valueFormatter: (v) => pct(v as number) } },
        { name: "Average review", type: "line", yAxisIndex: 1, data: d.map((b) => (b.orders >= 30 ? b.avg_review : null)), connectNulls: false, symbol: "none", smooth: 0.3, lineStyle: { width: 2, color: t.fg }, itemStyle: { color: t.fg }, tooltip: { valueFormatter: (v) => score(v as number) } },
      ],
    };
  }, [promise.data]);

  const stageChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = stages.data ?? [];
    const s = (name: string, key: "approve" | "seller_handling" | "transit", c: string) => ({ name, type: "bar" as const, stack: "d", data: d.map((x) => x[key]), itemStyle: { color: c }, barMaxWidth: 26 });
    return {
      tooltip: { trigger: "axis", valueFormatter: (v) => days(v as number) },
      legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      xAxis: { type: "category", data: d.map((x) => month(`${x.period}-01`)), ...axis(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => `${v} d` } },
      series: [s("Payment approval", "approve", t.series[3]!), s("Seller handling", "seller_handling", t.series[1]!), s("Carrier transit", "transit", t.series[0]!)],
    };
  }, [stages.data]);

  const routeChart = useCallback((t: ChartTokens): EChartsOption => {
    const r = routes.data ?? [];
    const sum = (key: "seller_state" | "customer_state") => Object.entries(r.reduce<Record<string, number>>((a, x) => ({ ...a, [x[key]]: (a[x[key]] ?? 0) + x.orders }), {})).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const sellers = sum("seller_state").slice(0, 7), customers = sum("customer_state").slice(0, 14);
    const cells = r.filter((x) => sellers.includes(x.seller_state) && customers.includes(x.customer_state))
      .map((x) => [customers.indexOf(x.customer_state), sellers.indexOf(x.seller_state), Number((x.avg_days ?? 0).toFixed(1)), x.orders]);
    return {
      tooltip: { formatter: (p) => { const v = (p as { value: number[] }).value; return `${sellers[v[1]!]} → ${customers[v[0]!]}<br/>${v[2]} days on average · ${count(v[3])} orders`; } },
      grid: { left: 8, right: 8, top: 8, bottom: 56, containLabel: true },
      xAxis: { type: "category", data: customers, name: "customer state", nameLocation: "middle", nameGap: 26, nameTextStyle: { color: t.axis }, ...axis(t), splitLine: { show: false } },
      yAxis: { type: "category", data: sellers, name: "seller state", nameTextStyle: { color: t.axis }, ...axis(t), splitLine: { show: false } },
      visualMap: { dimension: 2, min: 5, max: 25, calculable: false, orient: "horizontal", left: "center", bottom: 0, itemHeight: 140, itemWidth: 10, textStyle: { color: t.axis, fontSize: 11 },
        text: ["25+ days", "5 days"], inRange: { color: ["#e3edf6", "#5b8fbb", "#13263d"] } },
      series: [{ type: "heatmap", data: cells, label: { show: true, fontSize: 10, formatter: (p) => String((p as { value: number[] }).value[2]) }, itemStyle: { borderColor: t.surface, borderWidth: 2 } }],
    };
  }, [routes.data]);

  const columns = useMemo(() => [
    col.accessor("state", { header: "State", cell: (c) => <><strong style={{ fontWeight: 500 }}>{c.getValue()}</strong> <span className="muted">{STATE_NAME[c.getValue()]}</span></> }),
    col.accessor("orders", { header: "Delivered", meta: { numeric: true }, cell: (c) => count(c.getValue()) }),
    col.accessor("avg_days", { header: "Avg days", meta: { numeric: true }, cell: (c) => days(c.getValue()) }),
    col.accessor("avg_promise_days", { header: "Promised", meta: { numeric: true }, cell: (c) => days(c.getValue()) }),
    col.accessor("late_rate", { header: "Late", meta: { numeric: true }, cell: (c) => <span style={{ color: (c.getValue() ?? 0) > 0.1 ? "var(--bad)" : undefined }}>{pct(c.getValue())}</span> }),
    col.accessor("freight_share", { header: "Freight share", meta: { numeric: true }, cell: (c) => pct(c.getValue()) }),
    col.accessor("avg_review", { header: "Review", meta: { numeric: true }, cell: (c) => score(c.getValue()) }),
  ], []);

  const sel = states.data?.find((s) => s.state === filters.state);
  const total = states.data?.reduce((a, s) => a + s.orders, 0) ?? 0;

  return (
    <>
      <PageHead title="Delivery" lede="How long orders take to reach each state, how often the promised date is missed, and which stage the time goes to. Click a state to filter every page by it." />
      <div className="grid g-side-main">
        <Panel title="Delivery by state" sub={sel ? `${sel.state}: ${count(sel.orders)} delivered orders, ${days(sel.avg_days)} on average, ${pct(sel.late_rate)} late` : `${count(total)} delivered orders`}
          actions={<Seg label="Map shows" value={metric} onChange={setMetric} options={(Object.keys(METRICS) as MapMetric[]).filter((k) => k !== "freight_share").map((k) => ({ value: k, label: METRICS[k].label }))} />}>
          <Async q={states} height={420}>{() => <BrazilMap values={values} color={m.color} format={m.fmt} legend={m.legend} label={`${m.label} by state`} selected={filters.state} onSelect={(uf) => set({ state: filters.state === uf ? "" : uf })} />}</Async>
        </Panel>
        <Panel title="Routes: average days from seller state to customer state" sub="Busiest seller states (rows) and customer states (columns), routes with at least 20 delivered orders. Global state filter not applied.">
          <Async q={routes} height={420} empty={(d) => d.length === 0}>{() => <Chart option={routeChart} height={420} label="Heatmap of average delivery days by route" />}</Async>
        </Panel>
      </div>
      <div className="grid g-2">
        <Panel title="How accurate is the promised date?" sub="Orders by days between promise and delivery (blue: on time or early; amber: late), with the average review for each day that has at least 30 orders.">
          <Async q={promise} height={300} empty={(d) => d.length === 0}>{(d) => {
            const late = d.filter((b) => b.delta_days > 0).reduce((a, b) => a + b.share, 0);
            const early = d.filter((b) => b.delta_days < -7).reduce((a, b) => a + b.share, 0);
            const avg = (rows: typeof d) => { const n = rows.reduce((a, b) => a + b.orders, 0); return n ? rows.reduce((a, b) => a + (b.avg_review ?? 0) * b.orders, 0) / n : null; };
            const onTime = avg(d.filter((b) => b.delta_days <= 0)), lateReview = avg(d.filter((b) => b.delta_days > 0));
            return <><Chart option={promiseChart} height={280} label="Distribution of delivery against the promised date" />
              <p className="note">{pct(late)} of orders arrived late, while {pct(early)} arrived more than a week early. Reviews barely depend on how early an order is ({score(onTime)} on average), but drop to {score(lateReview)} once it is late: the promise matters more than the speed.</p></>;
          }}</Async>
        </Panel>
        <Panel title="Where the days go" sub="Average days per stage for delivered orders, by month of purchase.">
          <Async q={stages} height={300} empty={(d) => d.length === 0}>{() => <Chart option={stageChart} height={320} label="Average days in approval, seller handling and transit by month" />}</Async>
        </Panel>
      </div>
      <Panel flush title="All states" sub="Global state filter not applied, so states can be compared." actions={<ExportButton name="delivery-by-state" rows={states.data as Record<string, unknown>[] | undefined} />}>
        <Async q={states} height={300}>{(rows) => <DataTable data={rows} columns={columns} caption="Delivery by state" />}</Async>
      </Panel>
    </>
  );
}
