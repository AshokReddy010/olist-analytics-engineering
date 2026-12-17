import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Menu, Moon, RotateCcw, Search, Sun, SunMoon } from "lucide-react";
import { client, isSnapshot, unwrap } from "@/api/client";
import { DATA_END, DATA_START, PRESETS, useFilters, withFilters } from "@/lib/filters";
import { PAYMENT_TYPES, STATES } from "@/lib/brazil";
import { label } from "@/lib/format";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { NAV } from "@/nav";
import { CommandPalette } from "./CommandPalette";
import { Logo } from "./Logo";

function Sidebar({ open, onNavigate }: { open: boolean; onNavigate: () => void }) {
  const [params] = useSearchParams();
  const health = useQuery({ queryKey: ["health"], queryFn: () => unwrap(client.GET("/api/health")), staleTime: Infinity });
  const groups = [...new Set(NAV.map((n) => n.group))];
  return (
    <nav className={`sidebar ${open ? "open" : ""}`} aria-label="Main">
      <NavLink to={withFilters("/", params)} className="brand" onClick={onNavigate}>
        <Logo className="brand-mark" />
        <span><span className="brand-name">Olist Marketplace<br />Intelligence</span></span>
      </NavLink>
      <div className="nav">
        {groups.map((g) => (
          <div key={g} style={{ display: "contents" }}>
            <div className="nav-group">{g}</div>
            {NAV.filter((n) => n.group === g).map((n) => (
              <NavLink key={n.path} to={withFilters(n.path, params)} end={n.path === "/"} onClick={onNavigate}>
                <n.icon aria-hidden />{n.label}
              </NavLink>
            ))}
          </div>
        ))}
      </div>
      <div className="sidebar-foot">
        <span><span className="dot" aria-hidden />{isSnapshot ? "Static preview" : health.data ? `API v${health.data.version}` : "Connecting…"}</span>
        <span>Data: Olist public dataset, 2016–2018</span>
        {health.data && <span>Built {health.data.built_at.slice(0, 10)}</span>}
      </div>
    </nav>
  );
}

function FilterBar() {
  const { filters, set, reset, active } = useFilters();
  const [customOpen, setCustomOpen] = useState(false);
  const cats = useQuery({
    queryKey: ["category-list"],
    queryFn: () => unwrap(client.GET("/api/categories", { params: { query: { min_orders: 1 } } })),
    staleTime: Infinity,
  });
  const preset = PRESETS.find((p) => p.start === filters.start && p.end === filters.end);
  const showDates = customOpen || !preset;
  return (
    <div className="filters" role="group" aria-label="Global filters">
      <div className={`field ${preset && preset.start === DATA_START && preset.end === DATA_END ? "" : "active"}`}>
        <label htmlFor="f-period">Period</label>
        <select id="f-period" style={{ width: 196 }} value={showDates ? "custom" : `${preset!.start}|${preset!.end}`}
          onChange={(e) => {
            if (e.target.value === "custom") { setCustomOpen(true); return; }
            setCustomOpen(false);
            const [start, end] = e.target.value.split("|");
            set({ start, end });
          }}>
          {PRESETS.map((p) => <option key={p.label} value={`${p.start}|${p.end}`}>{p.label}</option>)}
          <option value="custom">Custom range…</option>
        </select>
      </div>
      {showDates && <div className="field">
        <label htmlFor="f-start" className="sr-only">From</label>
        <input id="f-start" type="date" min={DATA_START} max={filters.end} value={filters.start}
          onChange={(e) => { const v = e.target.value; if (v) set(v > filters.end ? { start: filters.end, end: v } : { start: v }); }} />
        <span className="muted">to</span>
        <label htmlFor="f-end" className="sr-only">To</label>
        <input id="f-end" type="date" min={filters.start} max={DATA_END} value={filters.end}
          onChange={(e) => { const v = e.target.value; if (v) set(v < filters.start ? { start: v, end: filters.start } : { end: v }); }} />
      </div>}
      <div className={`field ${filters.state ? "active" : ""}`}>
        <label htmlFor="f-state">State</label>
        <select id="f-state" style={{ width: 132 }} value={filters.state ?? ""} onChange={(e) => set({ state: e.target.value })}>
          <option value="">All</option>
          {[...STATES].sort((a, b) => a.name.localeCompare(b.name)).map((s) => <option key={s.uf} value={s.uf}>{s.name} ({s.uf})</option>)}
        </select>
      </div>
      <div className={`field ${filters.category ? "active" : ""}`}>
        <label htmlFor="f-cat">Category</label>
        <select id="f-cat" style={{ width: 150 }} value={filters.category ?? ""} onChange={(e) => set({ category: e.target.value })}>
          <option value="">All</option>
          {(cats.data ?? []).map((c) => c.category).sort().map((c) => <option key={c} value={c}>{label(c)}</option>)}
        </select>
      </div>
      <div className={`field ${filters.payment_type ? "active" : ""}`}>
        <label htmlFor="f-pay">Payment</label>
        <select id="f-pay" style={{ width: 96 }} value={filters.payment_type ?? ""} onChange={(e) => set({ payment_type: e.target.value })}>
          <option value="">All</option>
          {PAYMENT_TYPES.map((p) => <option key={p} value={p}>{label(p)}</option>)}
        </select>
      </div>
      {active > 0 && <button type="button" className="btn ghost" onClick={() => { setCustomOpen(false); reset(); }}><RotateCcw aria-hidden />Reset</button>}
    </div>
  );
}

function ThemeToggle() {
  const { choice, setChoice } = useTheme();
  const order: ThemeChoice[] = ["system", "light", "dark"];
  const Icon = choice === "light" ? Sun : choice === "dark" ? Moon : SunMoon;
  const next = order[(order.indexOf(choice) + 1) % order.length]!;
  return (
    <button type="button" className="btn icon ghost" onClick={() => setChoice(next)} aria-label={`Theme: ${choice}. Switch to ${next}.`} title={`Theme: ${choice}`}>
      <Icon aria-hidden />
    </button>
  );
}

export function Shell() {
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const loc = useLocation();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.getElementById("main")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    const page = NAV.find((n) => n.path === loc.pathname || (n.path !== "/" && loc.pathname.startsWith(n.path)));
    document.title = `${page?.label ?? "Olist"} · Olist Marketplace Intelligence`;
  }, [loc.pathname]);

  return (
    <div className="shell">
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>Skip to content</a>
      <Sidebar open={menu} onNavigate={() => setMenu(false)} />
      {menu && <div className="scrim" style={{ zIndex: 65 }} onClick={() => setMenu(false)} />}
      <div className="main">
        <div className="topbar">
          <button type="button" className="btn icon ghost menu-btn" onClick={() => setMenu(true)} aria-label="Open menu"><Menu aria-hidden /></button>
          <FilterBar />
          <div className="topbar-tools">
          <button type="button" className="btn search-btn" onClick={() => setPalette(true)} title="Search (Ctrl+K)">
            <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><Search aria-hidden /><span className="label-text">Search</span></span>
            <span className="kbd">Ctrl K</span>
          </button>
          <ThemeToggle />
          </div>
        </div>
        <main id="main" className="content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
    </div>
  );
}
