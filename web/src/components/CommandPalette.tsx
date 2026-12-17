import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { client, unwrap } from "@/api/client";
import { NAV } from "@/nav";

interface Hit { type: string; id: string; label: string; link: string }

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Ctrl+K: jump to any page, or find an order, seller, customer, product, category, state or metric. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const term = useDebounced(q.trim(), 180);
  const search = useQuery({
    queryKey: ["search", term],
    queryFn: () => unwrap(client.GET("/api/search", { params: { query: { q: term } } })),
    enabled: term.length >= 2,
  });

  const hits: Hit[] = useMemo(() => {
    const pages = NAV.filter((n) => !q || n.label.toLowerCase().includes(q.toLowerCase()) || n.description.toLowerCase().includes(q.toLowerCase()))
      .map((n) => ({ type: "page", id: n.path, label: n.label, link: n.path }));
    return [...pages, ...((search.data as Hit[] | undefined) ?? [])].slice(0, 14);
  }, [q, search.data]);

  useEffect(() => { input.current?.focus(); }, []);

  const go = (h: Hit) => { onClose(); navigate(h.link); };

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search">
        <input ref={input} value={q} placeholder="Search pages, order or seller id, category, state, metric…" aria-label="Search"
          role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={hits[sel] ? `hit-${sel}` : undefined}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            if (e.key === "Enter" && hits[sel]) go(hits[sel]);
          }} />
        <ul id="palette-list" role="listbox">
          {hits.map((h, i) => (
            <li key={`${h.type}-${h.id}`} id={`hit-${i}`} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)}>
              <a href={`#${h.link}`} onClick={(e) => { e.preventDefault(); go(h); }}>{h.label}<span className="kind">{h.type}</span></a>
            </li>
          ))}
          {hits.length === 0 && <li className="muted small" style={{ padding: 12 }}>No matches. Try the first characters of an order or seller id.</li>}
        </ul>
      </div>
    </>
  );
}
