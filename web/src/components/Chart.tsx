import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart, GraphChart, HeatmapChart, LineChart, ScatterChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";
import { useTheme } from "@/lib/theme";
import { readTokens, type ChartTokens } from "@/lib/chartTheme";

echarts.use([LineChart, BarChart, ScatterChart, HeatmapChart, GraphChart, GridComponent, TooltipComponent, LegendComponent,
  DataZoomComponent, MarkLineComponent, MarkAreaComponent, VisualMapComponent, CanvasRenderer]);

interface Props {
  /** Builds the option from the current theme tokens; called again whenever the theme changes. */
  option: (t: ChartTokens) => EChartsOption;
  height?: number;
  /** Plain-language summary for screen readers (and anyone who cannot see the chart). */
  label: string;
  onClick?: (params: echarts.ECElementEvent) => void;
}

export function Chart({ option, height = 280, label, onClick }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const { resolved } = useTheme();
  const clickRef = useRef(onClick);
  useEffect(() => { clickRef.current = onClick; }, [onClick]);

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: "canvas" });
    chart.current = c;
    c.on("click", (p) => clickRef.current?.(p as echarts.ECElementEvent));
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => { ro.disconnect(); c.dispose(); chart.current = null; };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const t = readTokens();
    const base: EChartsOption = {
      color: t.series,
      textStyle: { fontFamily: t.font, color: t.fg2 },
      animationDuration: 350,
      tooltip: { backgroundColor: t.surface, borderColor: t.line, textStyle: { color: t.fg, fontSize: 12 }, confine: true },
      grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
    };
    c.setOption({ ...base, ...option(t) }, { notMerge: true });
  }, [option, resolved]);

  return <div ref={el} role="img" aria-label={label} style={{ width: "100%", height }} />;
}
