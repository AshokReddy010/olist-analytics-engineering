import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { client, unwrap } from "@/api/client";
import type { Schema } from "@/api/types";
import { Chart } from "@/components/Chart";
import { DataTable } from "@/components/DataTable";
import { Async, Drawer, ExportButton, Facts, PageHead, Panel } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { STATE_NAME } from "@/lib/brazil";
import { query, useFilters, withFilters } from "@/lib/filters";
import { count, date, label, money, month, pct, score, shortId } from "@/lib/format";

const col = createColumnHelper<Schema<"Category">>();

function ProductDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["product", id], queryFn: () => unwrap(client.GET("/api/products/{product_id}", { params: { path: { product_id: id } } })) });
  const chart = useCallback((t: ChartTokens): EChartsOption => {
    const m = ((q.data as { monthly?: { period: string; units: number }[] } | undefined)?.monthly ?? []);
    return { tooltip: { trigger: "axis" }, xAxis: { type: "category", data: m.map((x) => month(x.period)), ...axis(t), splitLine: { show: false } }, yAxis: { type: "value", ...axis(t) },
      series: [{ name: "Units", type: "bar", data: m.map((x) => x.units), itemStyle: { color: t.series[0] }, barMaxWidth: 18 }] };
  }, [q.data]);
  return (
    <Drawer title={`Product ${shortId(id)}`} sub={id} onClose={onClose}>
      <Async q={q} height={400}>{(d) => {
        const p = (d as { product: Record<string, string | number | null> }).product;
        const s = (d as { sales: Record<string, string | number | null> }).sales;
        return (<>
          <Facts items={[["Category", label(String(p.category_name))], ["Portuguese name", String(p.category_name_pt ?? "–")], ["Photos", String(p.photo_count ?? "–")],
            ["Weight", p.weight_g ? `${count(Number(p.weight_g))} g` : "–"], ["Size", p.length_cm ? `${p.length_cm} × ${p.width_cm} × ${p.height_cm} cm` : "–"]]} />
          <Facts items={[["Units sold", count(Number(s.units))], ["Revenue", money(Number(s.revenue))], ["Average price", money(Number(s.avg_price))], ["Average review", score(s.avg_review as number | null)],
            ["Sellers", count(Number(s.sellers))], ["First sold", date(String(s.first_sold))], ["Last sold", date(String(s.last_sold))]]} />
          <section><h3 style={{ marginBottom: 8 }}>Units by month</h3><Chart option={chart} height={200} label="Units sold per month" /></section>
        </>);
      }}</Async>
    </Drawer>
  );
}

function CategoryDetail({ name }: { name: string }) {
  const { filters } = useFilters();
  const [params, setParams] = useSearchParams();
  const q = query({ ...filters, category: undefined });
  const d = useQuery({ queryKey: ["category", name, q], queryFn: () => unwrap(client.GET("/api/categories/{name}", { params: { path: { name }, query: q } })) });
  const trend = useCallback((t: ChartTokens): EChartsOption => {
    const m = d.data?.trend as { period: string; revenue: number; avg_review: number | null }[] | undefined ?? [];
    return { tooltip: { trigger: "axis" }, legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      xAxis: { type: "category", data: m.map((x) => month(x.period)), ...axis(t), splitLine: { show: false } },
      yAxis: [{ type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => money(v) } }, { type: "value", min: (v: { min: number }) => Math.max(1, Math.floor(v.min * 2) / 2), max: 5, ...axis(t), splitLine: { show: false } }],
      series: [{ name: "Revenue", type: "bar", data: m.map((x) => x.revenue), itemStyle: { color: t.series[0] }, barMaxWidth: 20, tooltip: { valueFormatter: (v) => money(v as number) } },
        { name: "Average review", type: "line", yAxisIndex: 1, data: m.map((x) => x.avg_review), itemStyle: { color: t.series[1] }, symbolSize: 4, tooltip: { valueFormatter: (v) => score(v as number) } }] };
  }, [d.data]);
  const open = (product: string) => setParams((p) => { const n = new URLSearchParams(p); n.set("product", product); return n; });
  return (
    <Panel title={label(name)} sub="Category detail. Close it to see all categories." actions={<a className="btn" href={`#${withFilters("/products", params, {}).replace(/([?&])category=[^&]*/, "$1")}`} onClick={(e) => { e.preventDefault(); setParams((p) => { const n = new URLSearchParams(p); n.delete("category"); return n; }); }}>Back to all categories</a>}>
      <Async q={d} height={400}>{(x) => {
        const c = x.category;
        const products = x.top_products as { product_id: string; units: number; revenue: number; avg_price: number; avg_review: number | null }[];
        const sellers = x.top_sellers as { seller_id: string; seller_state: string; units: number; revenue: number }[];
        const states = x.states as { state: string; orders: number; revenue: number }[];
        return (
          <div className="grid">
            <Facts items={[["Revenue", money(c.revenue)], ["Share of marketplace", pct(c.share)], ["Orders", count(c.orders)], ["Sellers", count(c.sellers)], ["Average price", money(c.avg_price)],
              ["Freight share", pct(c.freight_share)], ["Late deliveries", pct(c.late_rate)], ["Average review", score(c.avg_review)]]} />
            <Chart option={trend} height={260} label={`Monthly revenue and review for ${label(name)}`} />
            <div className="grid g-3">
              <div><h3 style={{ marginBottom: 8 }}>Top products</h3><table className="data"><thead><tr><th>Product</th><th className="num">Units</th><th className="num">Revenue</th></tr></thead>
                <tbody>{products.map((p) => <tr key={p.product_id} className="clickable" tabIndex={0} onClick={() => open(p.product_id)} onKeyDown={(e) => e.key === "Enter" && open(p.product_id)}><td className="mono-id">{shortId(p.product_id)}</td><td className="num">{count(p.units)}</td><td className="num">{money(p.revenue)}</td></tr>)}</tbody></table></div>
              <div><h3 style={{ marginBottom: 8 }}>Top sellers</h3><table className="data"><thead><tr><th>Seller</th><th>State</th><th className="num">Revenue</th></tr></thead>
                <tbody>{sellers.map((s) => <tr key={s.seller_id}><td><a href={`#${withFilters("/sellers", params, { id: s.seller_id })}`}>{shortId(s.seller_id)}</a></td><td>{s.seller_state}</td><td className="num">{money(s.revenue)}</td></tr>)}</tbody></table></div>
              <div><h3 style={{ marginBottom: 8 }}>Where it sells</h3><table className="data"><thead><tr><th>State</th><th className="num">Orders</th><th className="num">Revenue</th></tr></thead>
                <tbody>{states.slice(0, 10).map((s) => <tr key={s.state}><td title={STATE_NAME[s.state]}>{s.state}</td><td className="num">{count(s.orders)}</td><td className="num">{money(s.revenue)}</td></tr>)}</tbody></table></div>
            </div>
          </div>
        );
      }}</Async>
    </Panel>
  );
}

export default function Products() {
  const { filters } = useFilters();
  const [params, setParams] = useSearchParams();
  const category = params.get("category");
  const product = params.get("product");
  const [minOrders, setMinOrders] = useState(50);
  const q = query({ ...filters, category: undefined });
  const cats = useQuery({ queryKey: ["categories", q, minOrders], queryFn: () => unwrap(client.GET("/api/categories", { params: { query: { ...q, min_orders: minOrders } } })) });
  const openCat = (c: string) => setParams((p) => { const n = new URLSearchParams(p); n.set("category", c); return n; });

  const scatter = useCallback((t: ChartTokens): EChartsOption => {
    const d = cats.data ?? [];
    const maxOrders = Math.max(1, ...d.map((c) => c.orders));
    return {
      tooltip: { formatter: (p) => { const c = d[(p as { dataIndex: number }).dataIndex]; return c ? `<b>${label(c.category)}</b><br/>Average price ${money(c.avg_price)}<br/>Average review ${score(c.avg_review)}<br/>${count(c.orders)} orders · ${pct(c.late_rate)} late` : ""; } },
      grid: { left: 8, right: 24, top: 16, bottom: 36, containLabel: true },
      xAxis: { type: "log", name: "average item price (log scale)", nameLocation: "middle", nameGap: 28, nameTextStyle: { color: t.axis }, ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => money(v) } },
      yAxis: { type: "value", min: 3.4, max: 4.6, name: "average review", nameTextStyle: { color: t.axis }, ...axis(t) },
      series: [{ type: "scatter", data: d.map((c) => [c.avg_price, c.avg_review, c.orders]), symbolSize: (v: number[]) => 6 + 34 * Math.sqrt(v[2]! / maxOrders),
        itemStyle: { color: t.series[0], opacity: 0.65, borderColor: t.surface, borderWidth: 1 },
        label: { show: true, position: "right", fontSize: 10, color: t.fg2, formatter: (p) => { const c = d[(p as { dataIndex: number }).dataIndex]; return c && c.orders > maxOrders / 4 ? label(c.category) : ""; } } }],
    };
  }, [cats.data]);

  const columns = useMemo(() => [
    col.accessor("category", { header: "Category", cell: (c) => label(c.getValue()) }),
    col.accessor("revenue", { header: "Revenue", meta: { numeric: true }, cell: (c) => money(c.getValue()) }),
    col.accessor("share", { header: "Share", meta: { numeric: true }, cell: (c) => pct(c.getValue()) }),
    col.accessor("orders", { header: "Orders", meta: { numeric: true }, cell: (c) => count(c.getValue()) }),
    col.accessor("sellers", { header: "Sellers", meta: { numeric: true }, cell: (c) => count(c.getValue()) }),
    col.accessor("avg_price", { header: "Avg price", meta: { numeric: true }, cell: (c) => money(c.getValue()) }),
    col.accessor("freight_share", { header: "Freight", meta: { numeric: true }, cell: (c) => pct(c.getValue()) }),
    col.accessor("late_rate", { header: "Late", meta: { numeric: true }, cell: (c) => <span style={{ color: (c.getValue() ?? 0) > 0.1 ? "var(--bad)" : undefined }}>{pct(c.getValue())}</span> }),
    col.accessor("avg_review", { header: "Review", meta: { numeric: true }, cell: (c) => <span style={{ color: (c.getValue() ?? 5) < 3.9 ? "var(--bad)" : undefined }}>{score(c.getValue())}</span> }),
  ], []);

  return (
    <>
      <PageHead title="Products" lede="Categories by revenue, price, freight, delays and reviews. Open a category to see its trend, best products, top sellers and where it sells." />
      {category ? <CategoryDetail name={category} /> : (
        <>
          <Panel title="Price against satisfaction" sub="Each bubble is a category, sized by orders. Click one to open it.">
            <Async q={cats} height={380} empty={(d) => d.length === 0}>{() => <Chart option={scatter} height={380} label="Categories by average price and average review" onClick={(p) => { const c = cats.data?.[p.dataIndex]; if (c) openCat(c.category); }} />}</Async>
          </Panel>
          <Panel flush title={cats.data ? `${cats.data.length} categories` : "Categories"} sub="Click a row to open the category; click a header to sort."
            actions={<>
              <div className="field"><label htmlFor="p-min">Min. orders</label><select id="p-min" value={minOrders} onChange={(e) => setMinOrders(Number(e.target.value))}>{[1, 50, 200, 1000].map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
              <ExportButton name="categories" rows={cats.data as Record<string, unknown>[] | undefined} />
            </>}>
            <Async q={cats} height={500} empty={(d) => d.length === 0}>{(rows) => <DataTable data={rows} columns={columns} caption="Categories" onRowClick={(r) => openCat(r.category)} rowLabel={(r) => `Open ${label(r.category)}`} />}</Async>
          </Panel>
        </>
      )}
      {product && <ProductDrawer id={product} onClose={() => setParams((p) => { const n = new URLSearchParams(p); n.delete("product"); return n; })} />}
    </>
  );
}
