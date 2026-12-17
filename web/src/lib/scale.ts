/** Sequential colour scales for maps and heatmaps, interpolated in RGB between two token colours. */
function hex(h: string): [number, number, number] {
  const v = h.replace("#", "");
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

export function ramp(from: string, to: string) {
  const a = hex(from), b = hex(to);
  return (t: number) => {
    const k = Math.max(0, Math.min(1, t));
    const c = a.map((x, i) => Math.round(x + (b[i]! - x) * k));
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  };
}

/** True when dark text reads better than white on this colour (relative luminance above ~0.45). */
export function isLight(rgb: string): boolean {
  const [r, g, b] = (rgb.match(/\d+/g) ?? ["0", "0", "0"]).map(Number) as [number, number, number];
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
}

export const STEEL = ramp("#e3edf6", "#13263d");
export const AMBER = ramp("#fbf0db", "#8a4b0a");
