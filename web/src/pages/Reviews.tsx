import { useCallback, useEffect, useState } from "react";
import type { EChartsOption } from "echarts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { client, unwrap } from "@/api/client";
import { Chart } from "@/components/Chart";
import { Pager } from "@/components/DataTable";
import { Stars } from "@/components/OrderDrawer";
import { Async, Badge, Kpis, PageHead, Panel } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { query, useFilters } from "@/lib/filters";
import { count, date, month, pct, score } from "@/lib/format";

/** Common Portuguese phrases in Olist reviews, with what they mean, as one-click searches. */
const PHRASES: { pt: string; en: string }[] = [
  { pt: "atraso", en: "delay" }, { pt: "não recebi", en: "did not receive" }, { pt: "prazo", en: "deadline" }, { pt: "errado", en: "wrong item" },
  { pt: "defeito", en: "defect" }, { pt: "recomendo", en: "recommend" }, { pt: "antes do prazo", en: "before the deadline" }, { pt: "qualidade", en: "quality" },
];
const LIMIT = 10;
const SHORT_BUCKET: Record<string, string> = { "8+ days early": "8+ d early", "Up to a week early or on time": "≤7 d early", "1 to 3 days late": "1–3 d late", "4 to 7 days late": "4–7 d late", "8+ days late": "8+ d late" };

export default function Reviews() {
  const { filters } = useFilters();
  const q = query(filters);
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [scoreFilter, setScoreFilter] = useState<number | undefined>();
  const [lateOnly, setLateOnly] = useState(false);
  const [offset, setOffset] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setTerm(text.trim()); setOffset(0); }, 300); return () => clearTimeout(t); }, [text]);

  const summary = useQuery({ queryKey: ["rsummary", q], queryFn: () => unwrap(client.GET("/api/reviews/summary", { params: { query: q } })) });
  const args = { ...q, ...(term ? { q: term } : {}), ...(scoreFilter ? { score: scoreFilter } : {}), late_only: lateOnly, limit: LIMIT, offset };
  const list = useQuery({ queryKey: ["reviews", args], queryFn: () => unwrap(client.GET("/api/reviews", { params: { query: args } })), placeholderData: keepPreviousData });

  const distChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = summary.data?.distribution as { score: number; reviews: number; share: number }[] | undefined ?? [];
    return { tooltip: { trigger: "axis", axisPointer: { type: "shadow" } }, grid: { left: 8, right: 48, top: 4, bottom: 4, containLabel: true },
      xAxis: { type: "value", show: false }, yAxis: { type: "category", data: d.map((x) => `${x.score} ★`), ...axis(t), splitLine: { show: false } },
      series: [{ type: "bar", barMaxWidth: 18, data: d.map((x) => ({ value: x.reviews, itemStyle: { color: x.score <= 2 ? t.bad : x.score === 3 ? t.signal : t.series[0], borderRadius: [0, 3, 3, 0] } })),
        label: { show: true, position: "right", color: t.fg2, fontSize: 11, formatter: (p) => pct(d[(p as { dataIndex: number }).dataIndex]?.share, 0) } }] };
  }, [summary.data]);

  const delayChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = summary.data?.by_delay as { bucket: string; reviews: number; avg_score: number; negative_share: number }[] | undefined ?? [];
    return { tooltip: { trigger: "axis" }, legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8 },
      xAxis: { type: "category", data: d.map((x) => SHORT_BUCKET[x.bucket] ?? x.bucket), ...axis(t), axisLabel: { ...axis(t).axisLabel, interval: 0 }, splitLine: { show: false } },
      yAxis: [{ type: "value", min: 1, max: 5, ...axis(t) }, { type: "value", max: 1, ...axis(t), splitLine: { show: false }, axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => `${Math.round(v * 100)}%` } }],
      series: [{ name: "Average score", type: "bar", barMaxWidth: 40, data: d.map((x) => x.avg_score), itemStyle: { color: t.series[0] }, tooltip: { valueFormatter: (v) => score(v as number) } },
        { name: "1–2 star share", type: "line", yAxisIndex: 1, data: d.map((x) => x.negative_share), itemStyle: { color: t.bad }, lineStyle: { color: t.bad }, symbolSize: 7, tooltip: { valueFormatter: (v) => pct(v as number) } }] };
  }, [summary.data]);

  const monthlyChart = useCallback((t: ChartTokens): EChartsOption => {
    const d = (summary.data?.monthly as { period: string; avg_score: number; reviews: number }[] | undefined ?? []).filter((x) => x.reviews >= 100);
    return { tooltip: { trigger: "axis", valueFormatter: (v) => score(v as number) }, xAxis: { type: "category", data: d.map((x) => month(`${x.period}-01`)), ...axis(t), splitLine: { show: false } },
      yAxis: { type: "value", min: 3.4, max: 4.5, ...axis(t) }, series: [{ name: "Average score", type: "line", data: d.map((x) => x.avg_score), smooth: 0.3, areaStyle: { opacity: 0.08 }, itemStyle: { color: t.series[0] }, symbolSize: 5 }] };
  }, [summary.data]);

  const s = summary.data;
  const negative = (s?.distribution as { score: number; share: number }[] | undefined)?.filter((x) => x.score <= 2).reduce((a, x) => a + x.share, 0);

  return (
    <>
      <PageHead title="Reviews" lede="What customers score, why, and what they write. Comments are in Portuguese; common phrases below are one click away, with their meaning." />
      <Kpis loading={summary.isPending} items={s && [
        { key: "reviews", label: "Reviews", value: count(s.reviews) },
        { key: "avg", label: "Average score", value: score(s.avg_score) },
        { key: "neg", label: "1–2 star reviews", value: pct(negative) },
        { key: "comment", label: "With a written comment", value: pct(s.with_comment / Math.max(1, s.reviews)), foot: <span>{count(s.with_comment)} comments</span> },
      ]} />
      <div className="grid g-3">
        <Panel title="Score distribution"><Async q={summary} height={220}>{() => <Chart option={distChart} height={220} label="Number of reviews for each score" />}</Async></Panel>
        <Panel title="Score by delivery timing" sub="Average score and share of 1–2 star reviews"><Async q={summary} height={220}>{() => <Chart option={delayChart} height={240} label="Average review score by how late or early the delivery was" />}</Async></Panel>
        <Panel title="Average score by month" sub="Months with at least 100 reviews"><Async q={summary} height={220}>{() => <Chart option={monthlyChart} height={240} label="Average review score per month" />}</Async></Panel>
      </div>
      <Panel title={list.data ? `${count(list.data.total)} comments` : "Comments"} sub="Newest first. Global filters apply."
        actions={<>
          <div className="field"><Search size={15} aria-hidden /><label htmlFor="r-q" className="sr-only">Words in the comment</label><input id="r-q" lang="pt-BR" placeholder="Search comments (Portuguese)" value={text} onChange={(e) => setText(e.target.value)} style={{ width: 210 }} /></div>
          <div className="field"><label htmlFor="r-s">Score</label><select id="r-s" value={scoreFilter ?? ""} onChange={(e) => { setScoreFilter(e.target.value ? Number(e.target.value) : undefined); setOffset(0); }}><option value="">Any</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} ★</option>)}</select></div>
          <label className="field" style={{ cursor: "pointer" }}><input type="checkbox" checked={lateOnly} onChange={(e) => { setLateOnly(e.target.checked); setOffset(0); }} style={{ height: "auto" }} /> Late orders only</label>
        </>}>
        <div className="filters" style={{ marginBottom: 16 }} role="group" aria-label="Common phrases">
          {PHRASES.map((p) => <button key={p.pt} type="button" className="btn" aria-pressed={term === p.pt} style={term === p.pt ? { borderColor: "var(--accent)", background: "var(--accent-soft)" } : undefined}
            onClick={() => setText(term === p.pt ? "" : p.pt)}><span lang="pt-BR">{p.pt}</span> <span className="muted">· {p.en}</span></button>)}
        </div>
        <Async q={list} height={400} empty={(d) => d.items.length === 0}>{(d) => (
          <div style={{ opacity: list.isPlaceholderData ? 0.6 : 1 }}>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 0 }}>
              {d.items.map((r) => (
                <li key={r.review_id} style={{ display: "grid", gap: 4, padding: "14px 0", borderTop: "1px solid var(--line)" }}>
                  <div className="filters"><Stars score={r.review_score} /><span className="muted small">{date(r.review_created_date)} · {r.customer_state}</span>
                    {r.is_late && <Badge tone="warn">Delivered {r.delivery_delta_days} d late</Badge>}</div>
                  {r.comment_title && <strong lang="pt-BR" style={{ fontWeight: 500 }}>{r.comment_title}</strong>}
                  <p lang="pt-BR" style={{ maxWidth: "75ch" }}>{r.comment_message ?? <span className="muted">No comment</span>}</p>
                </li>
              ))}
            </ul>
            <Pager total={d.total} limit={LIMIT} offset={offset} onChange={setOffset} />
          </div>
        )}</Async>
      </Panel>
    </>
  );
}
