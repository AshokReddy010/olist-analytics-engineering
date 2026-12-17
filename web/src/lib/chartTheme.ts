/** Chart colours and axis styling, read from the CSS design tokens. */
export interface ChartTokens {
  series: string[]; grid: string; axis: string; fg: string; fg2: string; surface: string; line: string;
  good: string; bad: string; signal: string; accent: string; font: string;
}

/** Reads the design tokens so charts follow the theme instead of hard-coding colours. */
export function readTokens(): ChartTokens {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string) => s.getPropertyValue(n).trim();
  return {
    series: ["--c1", "--c2", "--c3", "--c4", "--c5", "--c6", "--c7", "--c8"].map(v),
    grid: v("--chart-grid"), axis: v("--chart-axis"), fg: v("--fg"), fg2: v("--fg-2"), surface: v("--surface"),
    line: v("--line-strong"), good: v("--good"), bad: v("--bad"), signal: v("--signal"), accent: v("--accent"),
    font: v("--font-body") || "system-ui",
  };
}

/** Axis defaults shared by most charts. */
export const axis = (t: ChartTokens) => ({
  axisLine: { lineStyle: { color: t.line } },
  axisTick: { show: false },
  axisLabel: { color: t.axis, fontSize: 11 },
  splitLine: { lineStyle: { color: t.grid } },
});
