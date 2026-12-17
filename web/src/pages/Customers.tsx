import { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { client, unwrap } from "@/api/client";
import { Chart } from "@/components/Chart";
import { OrderDrawer, Stars, statusBadge } from "@/components/OrderDrawer";
import { Async, Badge, Drawer, ExportButton, Facts, PageHead, Panel } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { query, useFilters, withFilters } from "@/lib/filters";
import { count, date, money, month, pct, score, shortId, titleCase } from "@/lib/format";

const SEGMENT_TONE: Record<string, "good" | "warn" | "bad" | "info" | "neutral"> = {
  Champions: "good", "Loyal, slipping": "warn", "New, high value": "info", New: "info", "Needs attention": "warn", "At risk, high value": "bad", Hibernating: "neutral",
};

function CustomerDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [params, setParams] = useSearchParams();
  const [order, setOrder] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["customer", id], queryFn: () => unwrap(client.GET("/api/customers/{customer_id}", { params: { path: { customer_id: id } } })) });
  if (order) return <OrderDrawer orderId={order} onClose={() => setOrder(null)} />;
  return (
    <Drawer title={`Customer ${shortId(id)}`} sub={id} onClose={onClose}>
      <Async q={q} height={400}>{(d) => {
        const c = d.customer as Record<string, string | number | boolean | null>;
        const orders = d.orders as { order_id: string; purchased_at: string; order_status: string; order_value: number; review_score: number | null; is_late: boolean | null }[];
        return (
          <>
            <div className="filters"><Badge tone={SEGMENT_TONE[String(c.segment)] ?? "neutral"}>{String(c.segment)}</Badge><span className="muted small">{titleCase(String(c.customer_city))}, {String(c.customer_state)}</span></div>
            <Facts items={[["Lifetime value", money(Number(c.lifetime_value))], ["Orders", count(Number(c.order_count))], ["Average review", score(c.avg_review_score as number | null)],
              ["First order", date(String(c.first_order_at))], ["Last order", date(String(c.last_order_at))], ["Days since last order", count(Number(c.recency_days))],
              ["RFM scores", `R${c.r_score} · F${c.f_score} · M${c.m_score}`]]} />
            <p className="muted small">Recency, frequency and monetary value are each scored 1–5 against all customers (5 is best); the segment comes from the combination.</p>
            <section>
              <h3 style={{ marginBottom: 8 }}>Orders</h3>
              <table className="data"><thead><tr><th>Order</th><th>Date</th><th>Status</th><th className="num">Value</th><th>Review</th></tr></thead>
                <tbody>{orders.map((o) => <tr key={o.order_id} className="clickable" tabIndex={0} onClick={() => setOrder(o.order_id)} onKeyDown={(e) => e.key === "Enter" && setOrder(o.order_id)}>
                  <td className="mono-id">{shortId(o.order_id)}</td><td>{date(o.purchased_at)}</td><td>{statusBadge(o.order_status, o.is_late)}</td><td className="num">{money(o.order_value)}</td><td><Stars score={o.review_score} /></td></tr>)}</tbody></table>
            </section>
            <Link to={withFilters("/orders", params)} onClick={() => setParams((p) => { p.delete("id"); return p; })}>Search all orders</Link>
          </>
        );
      }}</Async>
    </Drawer>
  );
}

export default function Customers() {
  const { filters } = useFilters();
  const q = query(filters);
  const [params, setParams] = useSearchParams();
  const openId = params.get("id");
  const [lookup, setLookup] = useState("");
  const segments = useQuery({ queryKey: ["segments"], queryFn: () => unwrap(client.GET("/api/customers/segments")) });
  const cohorts = useQuery({ queryKey: ["cohorts"], queryFn: () => unwrap(client.GET("/api/customers/cohorts")) });
  const nvr = useQuery({ queryKey: ["nvr", q], queryFn: () => unwrap(client.GET("/api/customers/new-vs-returning", { params: { query: q } })) });
  const setOpen = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("id", id); else n.delete("id"); return n; });

  const segChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = [...(segments.data ?? [])].reverse();
    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      grid: { left: 8, right: 16, top: 28, bottom: 4, containLabel: true },
      xAxis: { type: "value", max: 0.3, ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => `${Math.round(v * 100)}%` } },
      yAxis: { type: "category", data: d.map((s) => s.segment), ...axis(t), splitLine: { show: false } },
      series: [
        { name: "Share of customers", type: "bar", data: d.map((s) => s.share), itemStyle: { color: t.series[0] }, barMaxWidth: 12, tooltip: { valueFormatter: (v) => pct(v as number) } },
        { name: "Share of revenue", type: "bar", data: d.map((s) => s.revenue / (segments.data ?? []).reduce((a, x) => a + x.revenue, 0)), itemStyle: { color: t.series[1] }, barMaxWidth: 12, tooltip: { valueFormatter: (v) => pct(v as number) } },
      ],
    };
  }, [segments.data]);

  const cohortChart = useCallback((t: ChartTokens): EChartsOption => {
    const cells = (cohorts.data ?? []).filter((c) => c.months_since_first_order >= 1 && c.months_since_first_order <= 12 && c.cohort_size >= 100);
    const months = [...new Set(cells.map((c) => c.cohort_month))].sort();
    return {
      tooltip: { formatter: (p) => { const v = (p as { value: number[] }).value; const c = cells.find((x) => months.indexOf(x.cohort_month) === v[1] && x.months_since_first_order === v[0]); return c ? `${month(c.cohort_month)} cohort (${count(c.cohort_size)} customers)<br/>Month ${c.months_since_first_order}: ${pct(c.retention_rate, 2)} ordered again` : ""; } },
      grid: { left: 8, right: 8, top: 8, bottom: 50, containLabel: true },
      xAxis: { type: "category", data: Array.from({ length: 12 }, (_, i) => String(i + 1)), name: "months after first order", nameLocation: "middle", nameGap: 24, nameTextStyle: { color: t.axis }, ...axis(t), splitLine: { show: false } },
      yAxis: { type: "category", data: months.map(month), inverse: true, ...axis(t), splitLine: { show: false } },
      visualMap: { dimension: 2, min: 0, max: 0.01, orient: "horizontal", left: "center", bottom: 0, itemHeight: 140, itemWidth: 10, text: ["1%+", "0%"], textStyle: { color: t.axis, fontSize: 11 }, inRange: { color: ["#e3edf6", "#5b8fbb", "#13263d"] } },
      series: [{ type: "heatmap", data: cells.map((c) => [c.months_since_first_order - 1, months.indexOf(c.cohort_month), c.retention_rate]), itemStyle: { borderColor: t.surface, borderWidth: 1 },
        label: { show: true, fontSize: 9, formatter: (p) => { const v = (p as { value: number[] }).value[2]!; return v === 0 ? "" : (v * 100).toFixed(1); } } }],
    };
  }, [cohorts.data]);

  const nvrChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = nvr.data ?? [];
    return {
      tooltip: { trigger: "axis" }, legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      xAxis: { type: "category", data: d.map((x) => month(x.period)), ...axis(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axis(t) },
      series: [
        { name: "New customers", type: "bar", stack: "c", data: d.map((x) => x.new_customers), itemStyle: { color: t.series[0] }, barMaxWidth: 24 },
        { name: "Returning customers", type: "bar", stack: "c", data: d.map((x) => x.returning_customers), itemStyle: { color: t.series[1] }, barMaxWidth: 24 },
      ],
    };
  }, [nvr.data]);

  const repeatShare = useMemo(() => {
    const d = nvr.data ?? []; const r = d.reduce((a, x) => a + x.returning_customers, 0), n = d.reduce((a, x) => a + x.new_customers, 0);
    return n + r ? r / (n + r) : null;
  }, [nvr.data]);

  return (
    <>
      <PageHead title="Customers" lede="Who buys, who comes back and who is drifting away. Segments use recency, frequency and monetary value (RFM) as of the last day of data."
        actions={<form className="field" onSubmit={(e) => { e.preventDefault(); if (/^[0-9a-f]{32}$/.test(lookup.trim())) setOpen(lookup.trim()); }}>
          <Search size={15} aria-hidden /><label htmlFor="c-id" className="sr-only">Customer id</label>
          <input id="c-id" placeholder="Open a customer by full id" value={lookup} onChange={(e) => setLookup(e.target.value)} style={{ width: 230 }} /></form>} />
      {repeatShare != null && <p className="note">Only {pct(repeatShare)} of monthly buyers in the period had bought before. Olist's growth came almost entirely from new customers, which makes keeping the {count(segments.data?.find((s) => s.segment === "At risk, high value")?.customers)} “at risk, high value” customers the clearest retention opportunity.</p>}
      <div className="grid g-main-side">
        <Panel flush title="Segments" sub="All customers with at least one order. Global filters do not apply." actions={<ExportButton name="customer-segments" rows={segments.data as Record<string, unknown>[] | undefined} />}>
          <Async q={segments} height={320}>{(rows) => (
            <div className="table-wrap" tabIndex={0}><table className="data">
              <thead><tr><th>Segment</th><th className="num">Customers</th><th className="num">Revenue</th><th className="num">Avg order</th><th className="num">Days since last</th><th>What to do</th></tr></thead>
              <tbody>{rows.map((s) => <tr key={s.segment}><td><Badge tone={SEGMENT_TONE[s.segment] ?? "neutral"}>{s.segment}</Badge></td><td className="num">{count(s.customers)} <span className="muted">{pct(s.share, 0)}</span></td>
                <td className="num">{money(s.revenue)}</td><td className="num">{money(s.avg_order_value)}</td><td className="num">{Math.round(s.avg_recency_days)}</td><td style={{ whiteSpace: "normal", minWidth: 220 }} className="small">{s.action}</td></tr>)}</tbody>
            </table></div>
          )}</Async>
        </Panel>
        <Panel title="Customers against revenue" sub="Share of each by segment">
          <Async q={segments} height={320}>{() => <Chart option={segChart} height={320} label="Share of customers and of revenue by segment" />}</Async>
        </Panel>
      </div>
      <div className="grid g-2">
        <Panel title="Cohort retention" sub="Share of each month's new customers who ordered again 1–12 months later (%). Cohorts under 100 customers left out.">
          <Async q={cohorts} height={380}>{() => <Chart option={cohortChart} height={400} label="Cohort retention heatmap" />}</Async>
        </Panel>
        <Panel title="New and returning customers by month" sub="A customer is returning if they had ordered before that month.">
          <Async q={nvr} height={380} empty={(d) => d.length === 0}>{() => <Chart option={nvrChart} height={400} label="New and returning customers per month" />}</Async>
        </Panel>
      </div>
      {openId && <CustomerDrawer id={openId} onClose={() => setOpen(null)} />}
    </>
  );
}
