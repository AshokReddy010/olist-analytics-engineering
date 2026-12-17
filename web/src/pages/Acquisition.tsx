import { useCallback, useEffect, useState } from "react";
import type { EChartsOption } from "echarts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { client, unwrap } from "@/api/client";
import { Chart } from "@/components/Chart";
import { Async, ErrorBox, ExportButton, Facts, PageHead, Panel, Seg } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { count, date, label, money, pct, shortId } from "@/lib/format";

interface SegmentRow { group: string; signed: number; activated: number; median_days: number | null; revenue: number }
type SegBy = "business_segment" | "lead_type" | "business_type";

export default function Acquisition() {
  const funnel = useQuery({ queryKey: ["funnel"], queryFn: () => unwrap(client.GET("/api/funnel")) });
  const [segBy, setSegBy] = useState<SegBy>("business_segment");
  const segs = useQuery({ queryKey: ["funnel-seg", segBy], queryFn: () => unwrap(client.GET("/api/funnel/segments", { params: { query: { by: segBy } } })) });
  const opts = useQuery({ queryKey: ["lead-options"], queryFn: () => unwrap(client.GET("/api/lead-score/options")) });
  const [lead, setLead] = useState({ origin: "paid_search", landing_page_id: "", weekday: "Tuesday" as const as string });
  const score = useMutation({
    mutationFn: (body: { origin: string; landing_page_id: string; weekday: string }) =>
      unwrap(client.POST("/api/lead-score", { body: { ...body, weekday: body.weekday as "Monday" } })),
  });

  // Score the default lead once the options arrive, so the panel shows a worked example straight away.
  const firstPage = opts.data?.landing_pages[0];
  const { mutate } = score;
  useEffect(() => { if (firstPage) mutate({ origin: "paid_search", landing_page_id: firstPage, weekday: "Tuesday" }); }, [firstPage, mutate]);

  const funnelChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = [...(funnel.data ?? [])].reverse();
    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } }, legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      grid: { left: 8, right: 16, top: 28, bottom: 4, containLabel: true },
      xAxis: { type: "value", ...axis(t) }, yAxis: { type: "category", data: d.map((r) => label(r.origin)), ...axis(t), splitLine: { show: false } },
      series: [
        { name: "Leads", type: "bar", data: d.map((r) => r.leads), itemStyle: { color: t.series[6] }, barGap: "-100%", barMaxWidth: 18 },
        { name: "Signed", type: "bar", data: d.map((r) => r.closed_deals), itemStyle: { color: t.series[0] }, barGap: "-100%", barMaxWidth: 18 },
        { name: "Sold something", type: "bar", data: d.map((r) => r.activated_sellers), itemStyle: { color: t.series[1] }, barGap: "-100%", barMaxWidth: 18 },
      ],
    };
  }, [funnel.data]);

  const liftChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = (opts.data?.deciles ?? []) as { decile: number; leads: number; closed: number; close_rate: number }[];
    const avg = (opts.data?.model as { test_close_rate?: number } | undefined)?.test_close_rate ?? 0;
    const mine = score.data?.decile;
    return {
      grid: { left: 8, right: 16, top: 24, bottom: 34, containLabel: true },
      tooltip: { trigger: "axis", valueFormatter: (v) => pct(v as number) },
      xAxis: { type: "category", data: d.map((x) => `D${x.decile}`), name: "model decile (1 = best)", nameLocation: "middle", nameGap: 26, nameTextStyle: { color: t.axis }, ...axis(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => `${Math.round(v * 100)}%` } },
      series: [{ name: "Signed", type: "bar", barMaxWidth: 28, data: d.map((x) => ({ value: x.close_rate, itemStyle: { color: x.decile === mine ? t.signal : t.series[0], borderRadius: [3, 3, 0, 0] } })),
        markLine: { silent: true, symbol: "none", lineStyle: { color: t.fg2, type: "dashed" }, label: { formatter: `average ${pct(avg)}`, color: t.fg2, position: "insideEndTop" }, data: [{ yAxis: avg }] } }],
    };
  }, [opts.data, score.data]);

  const model = opts.data?.model as { auc: number; train_leads: number; test_leads: number; test_close_rate: number; trained_until: string; tested_from: string } | undefined;
  const pages = opts.data?.landing_pages ?? [];
  const r = score.data;

  return (
    <>
      <PageHead title="Seller acquisition" lede="Olist grows by signing new sellers. This is the funnel from marketing-qualified lead to signed seller to first sale, by channel and segment, and a model that scores new leads so the sales team calls the best ones first." />
      <div className="grid g-main-side">
        <Panel flush title="Funnel by channel" sub="Leads from June 2017 to May 2018." actions={<ExportButton name="funnel-by-channel" rows={funnel.data as Record<string, unknown>[] | undefined} />}>
          <Async q={funnel} height={360}>{(rows) => (
            <div className="table-wrap" tabIndex={0}><table className="data">
              <thead><tr><th>Channel</th><th className="num">Leads</th><th className="num">Signed</th><th className="num">Lead → signed</th><th className="num">Signed → sold</th><th className="num">Median days to sign</th><th className="num">Revenue so far</th></tr></thead>
              <tbody>{rows.map((f) => <tr key={f.origin}><td>{label(f.origin)}</td><td className="num">{count(f.leads)}</td><td className="num">{count(f.closed_deals)}</td>
                <td className="num"><span className="bar-cell"><i style={{ width: `${f.lead_to_close_rate * 300}px` }} />{pct(f.lead_to_close_rate)}</span></td><td className="num">{pct(f.close_to_activation_rate)}</td>
                <td className="num">{f.median_days_to_close ?? "–"}</td><td className="num">{money(f.revenue_from_channel)}</td></tr>)}</tbody>
            </table></div>
          )}</Async>
        </Panel>
        <Panel title="Leads, signed and selling" sub="Bars overlap: each is a subset of the one behind it."><Async q={funnel} height={360}>{() => <Chart option={funnelChart} height={360} label="Leads, signed sellers and sellers with a sale, by channel" />}</Async></Panel>
      </div>

      <div className="grid g-2">
        <Panel title="Score a new lead" sub="The model runs on the server for each request.">
          <Async q={opts} height={380}>{(o) => (
            <form className="form" onSubmit={(e) => { e.preventDefault(); score.mutate({ ...lead, landing_page_id: lead.landing_page_id || pages[0]! }); }}>
              <div className="grid g-3">
                <label htmlFor="l-origin">Channel<select id="l-origin" value={lead.origin} onChange={(e) => setLead((l) => ({ ...l, origin: e.target.value }))}>{o.origins.map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></label>
                <label htmlFor="l-page">Landing page<select id="l-page" value={lead.landing_page_id || pages[0]} onChange={(e) => setLead((l) => ({ ...l, landing_page_id: e.target.value }))}>
                  {pages.map((p, i) => <option key={p} value={p}>Page {i + 1} · {shortId(p)}</option>)}<option value="other">Any other page</option></select></label>
                <label htmlFor="l-day">Contact day<select id="l-day" value={lead.weekday} onChange={(e) => setLead((l) => ({ ...l, weekday: e.target.value }))}>{o.weekdays.map((d) => <option key={d}>{d}</option>)}</select></label>
              </div>
              <div><button className="btn primary" type="submit" disabled={score.isPending}>{score.isPending ? "Scoring…" : "Score lead"}</button></div>
              {score.error && <ErrorBox error={score.error} />}
              {r && (
                <div className="grid" aria-live="polite">
                  <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
                    <span className="kpi-value">Decile {r.decile}</span>
                    <span className="muted">of 10 · {pct(r.expected_close_rate)} of test-period leads in this decile signed, against {pct(r.average_close_rate)} overall ({r.lift.toFixed(1)}× the average)</span>
                  </div>
                  <div className="meter" role="img" aria-label={`Decile ${r.decile} of 10`}><i style={{ width: `${(11 - r.decile) * 10}%` }} /></div>
                  <table className="data"><thead><tr><th>What moved the score</th><th>Value</th><th className="num">Weight</th></tr></thead>
                    <tbody>{(r.contributions as { factor: string; value: string; weight: number }[]).map((c) => <tr key={c.factor}><td>{c.factor}</td><td>{c.value.length === 32 ? shortId(c.value) : label(c.value)}</td>
                      <td className="num" style={{ color: c.weight > 0 ? "var(--good)" : c.weight < 0 ? "var(--bad)" : undefined }}>{c.weight > 0 ? "+" : ""}{c.weight.toFixed(2)}</td></tr>)}</tbody></table>
                </div>
              )}
            </form>
          )}</Async>
        </Panel>
        <Panel title="Does the model rank leads well?" sub="Leads it had not seen, grouped by score decile: the share that signed. Your lead's decile is highlighted."
          foot={model && <>Logistic regression on channel, landing page and contact weekday. Trained on {count(model.train_leads)} leads up to {date(model.trained_until)}, tested on the next {count(model.test_leads)} (from {date(model.tested_from)}). Test AUC {model.auc.toFixed(2)}. Scores rank leads; they are not probabilities.</>}>
          <Async q={opts} height={320}>{() => <Chart option={liftChart} height={300} label="Close rate by model decile on the test period" />}</Async>
          {model && <div style={{ marginTop: 12 }}><Facts items={[["Test AUC", model.auc.toFixed(2)], ["Top-decile close rate", pct((opts.data?.deciles[0] as { close_rate: number } | undefined)?.close_rate)], ["Average close rate", pct(model.test_close_rate)]]} /></div>}
        </Panel>
      </div>

      <Panel title="Signed sellers by segment" actions={<Seg label="Group by" value={segBy} onChange={setSegBy} options={[{ value: "business_segment", label: "Segment" }, { value: "lead_type", label: "Lead type" }, { value: "business_type", label: "Business type" }]} />}>
        <Async q={segs} height={300} empty={(d) => d.length === 0}>{(data) => { const rows = data as unknown as SegmentRow[]; return (
          <div className="table-wrap" tabIndex={0}><table className="data">
            <thead><tr><th>{segBy === "business_segment" ? "Segment" : segBy === "lead_type" ? "Lead type" : "Business type"}</th><th className="num">Signed</th><th className="num">Sold something</th><th className="num">Activation</th><th className="num">Median days to sign</th><th className="num">Revenue so far</th></tr></thead>
            <tbody>{rows.slice(0, 15).map((s) => <tr key={s.group}><td>{label(s.group)}</td><td className="num">{count(s.signed)}</td><td className="num">{count(s.activated)}</td><td className="num">{pct(s.activated / Math.max(1, s.signed))}</td><td className="num">{s.median_days ?? "–"}</td><td className="num">{money(s.revenue)}</td></tr>)}</tbody>
          </table></div>
        ); }}</Async>
      </Panel>
    </>
  );
}
