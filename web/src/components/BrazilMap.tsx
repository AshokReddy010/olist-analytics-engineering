import { STATES } from "@/lib/brazil";
import { isLight } from "@/lib/scale";

interface Props {
  values: Record<string, number | null | undefined>;
  color: (t: number) => string;
  format: (v: number) => string;
  selected?: string;
  onSelect?: (uf: string) => void;
  legend: [string, string];
  label: string;
}

/** Brazil as a tile grid: one square per state in its rough position, shaded by a value. */
export function BrazilMap({ values, color, format, selected, onSelect, legend, label }: Props) {
  const nums = Object.values(values).filter((v): v is number => v != null);
  const min = Math.min(...nums), max = Math.max(...nums);
  const t = (v: number) => (max === min ? 0.5 : (v - min) / (max - min));
  return (
    <figure style={{ margin: 0 }}>
      <div className="tilemap" role="group" aria-label={label}>
        {Array.from({ length: 8 * 7 }, (_, i) => {
          const row = Math.floor(i / 7), col = i % 7;
          const s = STATES.find((x) => x.row === row && x.col === col);
          if (!s) return <span key={i} aria-hidden />;
          const v = values[s.uf];
          const bg = v == null ? "var(--surface-sunk)" : color(t(v));
          return (
            <button key={s.uf} type="button" className={`tile ${v == null || isLight(bg) ? "light" : ""}`} style={{ background: bg }}
              aria-pressed={selected === s.uf} onClick={() => onSelect?.(s.uf)}
              aria-label={`${s.name}: ${v == null ? "no data" : format(v)}`} title={`${s.name}: ${v == null ? "no data" : format(v)}`}>
              {s.uf}<small>{v == null ? "–" : format(v)}</small>
            </button>
          );
        })}
      </div>
      <figcaption className="legend"><span>{legend[0]}</span><i style={{ background: `linear-gradient(90deg, ${color(0)}, ${color(1)})` }} /><span>{legend[1]}</span></figcaption>
    </figure>
  );
}
