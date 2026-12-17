import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { client, unwrap } from "@/api/client";
import { withFilters } from "@/lib/filters";
import { date, days, label, money, moneyExact, shortId, titleCase } from "@/lib/format";
import { Async, Badge, Drawer, Facts } from "./ui";

interface OrderFacts {
  customer_unique_id: string; customer_city: string | null; customer_state: string | null; order_status: string;
  purchased_at: string; estimated_delivery_date: string | null; delivered_at: string | null; is_late: boolean | null;
  delivery_delta_days: number | null; days_to_deliver: number | null; items_value: number; freight_value: number;
  order_value: number; main_payment_type: string | null; max_installments: number | null; customer_order_number: number | null;
}

export function statusBadge(status: string, late?: boolean | null) {
  if (status === "canceled" || status === "unavailable") return <Badge tone="bad">{label(status)}</Badge>;
  if (status === "delivered") return late ? <Badge tone="warn">Delivered late</Badge> : <Badge tone="good">Delivered</Badge>;
  return <Badge tone="info">{label(status)}</Badge>;
}

export function Stars({ score }: { score: number | null | undefined }) {
  if (score == null) return <span className="muted">No review</span>;
  return <span aria-label={`${score} out of 5`} title={`${score} out of 5`} style={{ color: score <= 2 ? "var(--bad)" : score === 3 ? "var(--warn)" : "var(--signal)", letterSpacing: 1 }}>
    {"★".repeat(score)}<span style={{ color: "var(--line-strong)" }}>{"★".repeat(5 - score)}</span></span>;
}

export function OrderDrawer({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const [params] = useSearchParams();
  const q = useQuery({ queryKey: ["order", orderId], queryFn: () => unwrap(client.GET("/api/orders/{order_id}", { params: { path: { order_id: orderId } } })) });
  return (
    <Drawer title={`Order ${shortId(orderId)}`} sub={orderId} onClose={onClose}>
      <Async q={q} height={400}>{(d) => {
        const o = d.order as unknown as OrderFacts;
        const delivered = d.timeline.find((s) => s.step === "Delivered");
        const steps = [...d.timeline].sort((a, b) => (a.days_from_purchase ?? 1e9) - (b.days_from_purchase ?? 1e9));
        return (
          <>
            <div className="filters">{statusBadge(o.order_status, o.is_late)}{o.customer_order_number && o.customer_order_number > 1 && <Badge tone="info">Returning customer · order #{o.customer_order_number}</Badge>}</div>
            <Facts items={[
              ["Order value", moneyExact(o.order_value)], ["Items", moneyExact(o.items_value)], ["Freight", moneyExact(o.freight_value)],
              ["Payment", `${label(o.main_payment_type)}${o.max_installments && o.max_installments > 1 ? ` · ${o.max_installments} instalments` : ""}`],
              ["Customer", <Link key="c" to={withFilters("/customers", params, { id: o.customer_unique_id })}>{shortId(o.customer_unique_id)}</Link>],
              ["Ships to", `${titleCase(o.customer_city)}, ${o.customer_state ?? "–"}`],
            ]} />
            <section>
              <h3 style={{ marginBottom: 12 }}>Delivery timeline</h3>
              <ol className="timeline">
                {steps.map((s) => {
                  const isPromise = s.step === "Promised delivery";
                  const late = s.step === "Delivered" && o.is_late;
                  const cls = !s.at ? "missing" : late ? "late" : isPromise ? "" : "done";
                  return (
                    <li key={s.step} className={cls}>
                      <span className="pin" aria-hidden />
                      <div><strong style={{ fontWeight: 500 }}>{s.step}</strong><div className="muted small">{s.at ? date(String(s.at)) : "Did not happen"}</div></div>
                      <span className="muted small tabular">{s.days_from_purchase != null ? `day ${s.days_from_purchase.toFixed(1)}` : ""}</span>
                    </li>
                  );
                })}
              </ol>
              {delivered && o.delivery_delta_days != null && (
                <p className="note">{o.delivery_delta_days > 0 ? `Arrived ${o.delivery_delta_days} days after the promised date` : o.delivery_delta_days < 0 ? `Arrived ${-o.delivery_delta_days} days before the promised date` : "Arrived on the promised date"}, {days(o.days_to_deliver)} after purchase.</p>
              )}
            </section>
            <section>
              <h3 style={{ marginBottom: 8 }}>Items ({d.items.length})</h3>
              {d.items.length === 0 ? <p className="muted">This order has no items in the source data (it was {label(o.order_status).toLowerCase()} before any item was recorded).</p> : (
                <div className="table-wrap" tabIndex={0}><table className="data">
                  <thead><tr><th>Product</th><th>Seller</th><th className="num">Price</th><th className="num">Freight</th><th>Shipped</th></tr></thead>
                  <tbody>{d.items.map((i) => (
                    <tr key={i.order_item_number}>
                      <td><Link to={withFilters("/products", params, { product: i.product_id })}>{label(i.category_name)}</Link><div className="muted small">{shortId(i.product_id)}</div></td>
                      <td><Link to={withFilters("/sellers", params, { id: i.seller_id })}>{shortId(i.seller_id)}</Link><div className="muted small">{i.seller_state_at_sale}</div></td>
                      <td className="num">{money(i.item_price)}</td><td className="num">{money(i.freight_value)}</td>
                      <td>{i.is_shipped_late == null ? "–" : i.is_shipped_late ? <Badge tone="warn">Late</Badge> : <Badge tone="good">On time</Badge>}</td>
                    </tr>))}</tbody>
                </table></div>
              )}
            </section>
            <section>
              <h3 style={{ marginBottom: 8 }}>Review</h3>
              {d.review ? (() => {
                const r = d.review as { review_score: number; comment_title: string | null; comment_message: string | null; review_created_date: string | null };
                return <div style={{ display: "grid", gap: 6 }}><div><Stars score={r.review_score} /> <span className="muted small">{date(r.review_created_date)}</span></div>
                  {r.comment_title && <strong style={{ fontWeight: 500 }}>{r.comment_title}</strong>}
                  {r.comment_message ? <p lang="pt-BR">“{r.comment_message}”</p> : <p className="muted">No written comment.</p>}</div>;
              })() : <p className="muted">The customer did not leave a review.</p>}
            </section>
          </>
        );
      }}</Async>
    </Drawer>
  );
}
