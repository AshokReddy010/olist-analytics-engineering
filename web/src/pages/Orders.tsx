import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { Search } from "lucide-react";
import { client, unwrap } from "@/api/client";
import type { Schema } from "@/api/types";
import { DataTable, Pager } from "@/components/DataTable";
import { OrderDrawer, Stars, statusBadge } from "@/components/OrderDrawer";
import { Async, ExportButton, PageHead, Panel } from "@/components/ui";
import { query, useFilters } from "@/lib/filters";
import { date, label, moneyExact, plural, shortId } from "@/lib/format";

type Sort = "purchased" | "value" | "delivery" | "delay" | "review";
const SORT_BY_COLUMN: Record<string, Sort> = { purchased_at: "purchased", order_value: "value", days_to_deliver: "delivery", delivery_delta_days: "delay", review_score: "review" };
const COLUMN_BY_SORT = Object.fromEntries(Object.entries(SORT_BY_COLUMN).map(([k, v]) => [v, k])) as Record<Sort, string>;
const STATUSES = ["delivered", "shipped", "canceled", "unavailable", "invoiced", "processing", "created", "approved"];
const col = createColumnHelper<Schema<"OrderRow">>();
const LIMIT = 25;

export default function Orders() {
  const { filters } = useFilters();
  const [params, setParams] = useSearchParams();
  const openId = params.get("id");
  const [text, setText] = useState(openId ?? "");
  const [idPrefix, setIdPrefix] = useState("");
  const [status, setStatus] = useState("");
  const [review, setReview] = useState("");
  const [lateOnly, setLateOnly] = useState(false);
  const [sort, setSort] = useState<{ by: Sort; desc: boolean }>({ by: "purchased", desc: true });
  const [offset, setOffset] = useState(0);

  useEffect(() => { const t = setTimeout(() => { setIdPrefix(text.trim().toLowerCase()); setOffset(0); }, 250); return () => clearTimeout(t); }, [text]);
  const validPrefix = /^[0-9a-f]*$/.test(idPrefix);

  const args = { ...query(filters), ...(idPrefix && validPrefix ? { q: idPrefix } : {}), ...(status ? { status } : {}), ...(review ? { review: Number(review) } : {}),
    late_only: lateOnly, sort: sort.by, order: sort.desc ? "desc" as const : "asc" as const, limit: LIMIT, offset };
  const page = useQuery({ queryKey: ["orders", args], queryFn: () => unwrap(client.GET("/api/orders", { params: { query: args } })), placeholderData: keepPreviousData, enabled: validPrefix });

  const setOpen = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("id", id); else n.delete("id"); return n; });

  const columns = useMemo(() => [
    col.accessor("order_id", { header: "Order", enableSorting: false, cell: (c) => <span className="mono-id">{shortId(c.getValue())}</span> }),
    col.accessor("purchased_at", { header: "Purchased", cell: (c) => date(c.getValue()) }),
    col.accessor("order_status", { header: "Status", enableSorting: false, cell: (c) => statusBadge(c.getValue(), c.row.original.is_late) }),
    col.accessor("customer_state", { header: "State", enableSorting: false }),
    col.accessor("main_payment_type", { header: "Payment", enableSorting: false, cell: (c) => label(c.getValue()) }),
    col.accessor("item_count", { header: "Items", enableSorting: false, meta: { numeric: true } }),
    col.accessor("order_value", { header: "Value", meta: { numeric: true }, cell: (c) => moneyExact(c.getValue()) }),
    col.accessor("days_to_deliver", { header: "Days", meta: { numeric: true }, cell: (c) => c.getValue() ?? "–" }),
    col.accessor("delivery_delta_days", { header: "Vs promise", meta: { numeric: true }, cell: (c) => {
      const v = c.getValue(); if (v == null) return "–";
      return <span style={{ color: v > 0 ? "var(--bad)" : "var(--fg-2)" }}>{v > 0 ? `${v} d late` : v < 0 ? `${-v} d early` : "on time"}</span>;
    } }),
    col.accessor("review_score", { header: "Review", cell: (c) => <Stars score={c.getValue()} /> }),
  ], []);

  return (
    <>
      <PageHead title="Orders" lede="Every order in the selected period. Search by order id, narrow by status, delay or review, and open any order to see its delivery timeline, items and review." />
      <Panel flush title={page.data ? plural(page.data.total, "order") : "Orders"} sub="Global filters apply. Click a row for details."
        actions={<>
          <div className="field"><Search size={15} aria-hidden /><label htmlFor="o-q" className="sr-only">Order id</label>
            <input id="o-q" placeholder="Order id starts with…" value={text} onChange={(e) => setText(e.target.value)} style={{ width: 190 }} aria-invalid={!validPrefix} /></div>
          <div className="field"><label htmlFor="o-status">Status</label>
            <select id="o-status" value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></div>
          <div className="field"><label htmlFor="o-review">Review</label>
            <select id="o-review" value={review} onChange={(e) => { setReview(e.target.value); setOffset(0); }}><option value="">Any</option>{[1, 2, 3, 4, 5].map((s) => <option key={s} value={s}>{s} ★</option>)}</select></div>
          <label className="field" style={{ cursor: "pointer" }}><input type="checkbox" checked={lateOnly} onChange={(e) => { setLateOnly(e.target.checked); setOffset(0); }} style={{ height: "auto" }} /> Late only</label>
          <ExportButton name="orders" rows={page.data?.items as Record<string, unknown>[] | undefined} />
        </>}>
        {!validPrefix ? <p className="error-box">Order ids use only 0–9 and a–f.</p> : (
          <Async q={page} height={600} empty={(d) => d.items.length === 0}>{(d) => (
            <div style={{ opacity: page.isPlaceholderData ? 0.6 : 1 }}>
              <DataTable data={d.items} columns={columns} caption="Orders"
                sort={{ id: COLUMN_BY_SORT[sort.by], desc: sort.desc, sortable: Object.keys(SORT_BY_COLUMN), onChange: (id, desc) => { setSort({ by: SORT_BY_COLUMN[id]!, desc }); setOffset(0); } }}
                onRowClick={(r) => setOpen(r.order_id)} rowLabel={(r) => `Open order ${r.order_id}`} />
              <Pager total={d.total} limit={LIMIT} offset={offset} onChange={setOffset} />
            </div>
          )}</Async>
        )}
      </Panel>
      {openId && <OrderDrawer orderId={openId} onClose={() => setOpen(null)} />}
    </>
  );
}
