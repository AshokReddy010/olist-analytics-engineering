import { useCallback, useDeferredValue, useState } from "react";
import type { EChartsOption } from "echarts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { client, unwrap } from "@/api/client";
import { Chart } from "@/components/Chart";
import { Async, Delta, Facts, PageHead, Panel } from "@/components/ui";
import { axis, type ChartTokens } from "@/lib/chartTheme";
import { change, money, month, pct, score } from "@/lib/format";

export default function Forecast() {
  const f = useQuery({ queryKey: ["forecast"], queryFn: () => unwrap(client.GET("/api/forecast/revenue")) });
  const [shift, setShift] = useState(-2);
  const deferred = useDeferredValue(shift);
  const w = useQuery({ queryKey: ["whatif", deferred], queryFn: () => unwrap(client.GET("/api/whatif/delivery", { params: { query: { shift_days: deferred } } })), placeholderData: keepPreviousData });

  const chart = useCallback((t: ChartTokens): EChartsOption => {
    const p = f.data?.points ?? [];
    const lastActual = [...p].reverse().find((x) => x.actual != null);
    const fc = p.map((x) => (x.forecast != null ? x.forecast : x === lastActual ? x.actual : null));
    return {
      tooltip: { trigger: "axis", valueFormatter: (v) => (v == null ? "–" : money(v as number)) },
      legend: { top: 0, right: 0, textStyle: { color: t.fg2 }, itemWidth: 12, itemHeight: 8, data: ["Actual", "Forecast", "95% range"] },
      xAxis: { type: "category", data: p.map((x) => month(`${x.period}-01`)), boundaryGap: false, ...axis(t), splitLine: { show: false } },
      yAxis: { type: "value", ...axis(t), axisLabel: { ...axis(t).axisLabel, formatter: (v: number) => money(v) } },
      series: [
        { name: "range-low", type: "line", data: p.map((x) => x.low), stack: "band", lineStyle: { opacity: 0 }, symbol: "none", tooltip: { show: false } },
        { name: "95% range", type: "line", data: p.map((x) => (x.high != null && x.low != null ? x.high - x.low : null)), stack: "band", lineStyle: { opacity: 0 }, symbol: "none", areaStyle: { color: t.signal, opacity: 0.18 }, itemStyle: { color: t.signal }, tooltip: { show: false } },
        { name: "Actual", type: "line", data: p.map((x) => x.actual), symbolSize: 5, lineStyle: { width: 2.5, color: t.series[0] }, itemStyle: { color: t.series[0] } },
        { name: "Forecast", type: "line", data: fc, symbolSize: 5, lineStyle: { width: 2.5, type: "dashed", color: t.signal }, itemStyle: { color: t.signal } },
      ],
    };
  }, [f.data]);

  const m = f.data?.method as { method: string; alpha: number; beta: number; phi: number; holdout_months: number; holdout_mape: number; horizon: number } | undefined;
  const r = w.data;
  const reviewChange = r ? r.scenario_avg_review - r.baseline_avg_review : null;

  return (
    <>
      <PageHead title="Forecast and what-if" lede="Where revenue is heading over the next six months, how far to trust that, and what faster or slower delivery would likely do to review scores." />
      <Panel title="Monthly revenue: actual and forecast" sub="The dashed line continues the trend; the shaded band is the range in which 95% of outcomes would be expected to fall, if past errors are a guide."
        foot={m && <>Method: {m.method} (α {m.alpha}, β {m.beta}, damping φ {m.phi}). Tested by forecasting the last {m.holdout_months} known months from the months before them: average error {pct(m.holdout_mape)}. The damped trend flattens growth instead of extending it forever; the source data stops in August 2018, so this is a back-test of the method, not a live forecast.</>}>
        <Async q={f} height={360}>{() => <Chart option={chart} height={360} label="Actual and forecast monthly revenue with a 95 percent range" />}</Async>
      </Panel>
      <Panel title="What if deliveries were faster or slower?" sub="Every delivery moves by the same number of days; each order then takes the average review seen for orders that arrived that many days from the promise.">
        <div className="grid g-side-main" style={{ alignItems: "start" }}>
          <div className="form">
            <label htmlFor="shift" style={{ display: "block" }}>Move every delivery by <strong className="tabular" style={{ color: "var(--fg)" }}>{shift > 0 ? `+${shift}` : shift} days</strong> ({shift < 0 ? "earlier" : shift > 0 ? "later" : "no change"})</label>
            <input id="shift" type="range" min={-10} max={10} step={1} value={shift} onChange={(e) => setShift(Number(e.target.value))} aria-valuetext={`${shift} days`} />
            <div style={{ display: "flex", justifyContent: "space-between" }} className="muted small"><span>10 days earlier</span><span>10 days later</span></div>
            <p className="note">{r?.note}</p>
          </div>
          <Async q={w} height={200}>{(x) => (
            <div style={{ opacity: w.isPlaceholderData ? 0.6 : 1 }}>
              <Facts items={[
                ["Average review", <span key="r">{score(x.scenario_avg_review)} <Delta text={change(reviewChange, "score")} tone={(reviewChange ?? 0) > 0.0049 ? "good" : (reviewChange ?? 0) < -0.0049 ? "bad" : "flat"} /></span>],
                ["Late deliveries", <span key="l">{pct(x.scenario_late_rate)} <span className="muted small">from {pct(x.baseline_late_rate)}</span></span>],
                ["1–2 star reviews", <span key="n">{pct(x.scenario_negative_share)} <span className="muted small">from {pct(x.baseline_negative_share)}</span></span>],
              ]} />
              <p className="muted small" style={{ marginTop: 12 }}>
                {x.shift_days < 0 ? `Taking ${-x.shift_days} days off every delivery would cut late deliveries from ${pct(x.baseline_late_rate)} to ${pct(x.scenario_late_rate)}.` : x.shift_days > 0 ? `Adding ${x.shift_days} days to every delivery would raise late deliveries from ${pct(x.baseline_late_rate)} to ${pct(x.scenario_late_rate)}.` : "Move the slider to see the effect."}
                {" "}Most of the effect comes from orders crossing the promised date, which is where reviews fall sharply.
              </p>
            </div>
          )}</Async>
        </div>
      </Panel>
    </>
  );
}
