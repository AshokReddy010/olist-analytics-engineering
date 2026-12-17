import { useCallback, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { client, unwrap } from "@/api/client";
import { Chart } from "@/components/Chart";
import { DataTable } from "@/components/DataTable";
import { Async, Badge, ExportButton, Kpis, PageHead, Panel, Seg } from "@/components/ui";
import type { ChartTokens } from "@/lib/chartTheme";
import { count } from "@/lib/format";

interface TestRow { name: string; kind: string; test_type: string; model: string; column_name: string | null; status: string; failures: number; seconds: number }
interface ModelRow { name: string; resource_type: string; layer: string; description: string; materialized: string; columns: number; contract: boolean; tests: number }
const LAYERS = ["seeds", "staging", "snapshots", "intermediate", "marts", "other"];
const tcol = createColumnHelper<TestRow>();
const mcol = createColumnHelper<ModelRow>();
const STATUS_TONE: Record<string, "good" | "warn" | "bad"> = { pass: "good", warn: "warn", fail: "bad", error: "bad" };

export default function Quality() {
  const tests = useQuery({ queryKey: ["tests"], queryFn: () => unwrap(client.GET("/api/quality/tests")) });
  const models = useQuery({ queryKey: ["models"], queryFn: () => unwrap(client.GET("/api/catalog/models")) });
  const lineage = useQuery({ queryKey: ["lineage"], queryFn: () => unwrap(client.GET("/api/catalog/lineage")) });
  const [status, setStatus] = useState<"all" | "warn" | "pass">("all");
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(() => ((tests.data?.tests ?? []) as unknown as TestRow[]).filter((t) => status === "all" || t.status === status), [tests.data, status]);
  const tcols = useMemo(() => [
    tcol.accessor("status", { header: "Status", cell: (c) => <Badge tone={STATUS_TONE[c.getValue()] ?? "warn"}>{c.getValue()}</Badge> }),
    tcol.accessor("name", { header: "Test", cell: (c) => <span className="small" style={{ whiteSpace: "normal", wordBreak: "break-all" }}>{c.getValue()}</span> }),
    tcol.accessor("kind", { header: "Kind" }),
    tcol.accessor("model", { header: "Model", cell: (c) => c.getValue() || <span className="muted">several</span> }),
    tcol.accessor("column_name", { header: "Column", cell: (c) => c.getValue() ?? "–" }),
    tcol.accessor("failures", { header: "Rows failing", meta: { numeric: true }, cell: (c) => count(c.getValue()) }),
  ], []);
  const mcols = useMemo(() => [
    mcol.accessor("name", { header: "Model" }),
    mcol.accessor("layer", { header: "Layer" }),
    mcol.accessor("materialized", { header: "Materialized" }),
    mcol.accessor("contract", { header: "Contract", cell: (c) => (c.getValue() ? <Badge tone="info">enforced</Badge> : "–") }),
    mcol.accessor("tests", { header: "Tests", meta: { numeric: true } }),
    mcol.accessor("description", { header: "Description", cell: (c) => <span className="small" style={{ whiteSpace: "normal", display: "block", minWidth: 280 }}>{c.getValue()}</span> }),
  ], []);

  const graph = useCallback((t: ChartTokens): EChartsOption => {
    const nodes = (lineage.data?.nodes ?? []) as { name: string; resource_type: string; layer: string }[];
    const edges = (lineage.data?.edges ?? []) as { parent: string; child: string }[];
    const layerOf = (n: { layer: string; resource_type: string }) =>
      n.resource_type === "seed" ? "seeds" : n.resource_type === "snapshot" ? "snapshots" : LAYERS.includes(n.layer) ? n.layer : "other";
    const used = LAYERS.filter((l) => nodes.some((n) => layerOf(n) === l));
    const perLayer: Record<string, number> = {};
    const color: Record<string, string> = { staging: t.series[6]!, snapshots: t.series[2]!, intermediate: t.series[3]!, marts: t.series[0]!, seeds: t.series[4]!, other: t.series[7]! };
    const data = nodes.map((n) => {
      const l = layerOf(n); const i = (perLayer[l] = (perLayer[l] ?? 0) + 1) - 1;
      return { name: n.name, x: used.indexOf(l) * 230, y: i * 34, symbolSize: 10, itemStyle: { color: color[l] ?? t.series[0] }, label: { show: true, position: "right" as const, fontSize: 10, color: t.fg2 } };
    });
    return {
      tooltip: { formatter: (p) => { const x = p as { dataType?: string; name?: string; data?: { source?: string; target?: string } }; return x.dataType === "edge" ? `${x.data?.source} → ${x.data?.target}` : String(x.name); } },
      grid: undefined,
      series: [{ type: "graph", layout: "none", roam: true, left: 40, right: 170, top: 30, bottom: 30, data, edges: edges.filter((e) => nodes.some((n) => n.name === e.parent)).map((e) => ({ source: e.parent, target: e.child })),
        edgeSymbol: ["none", "arrow"], edgeSymbolSize: 5, lineStyle: { color: t.line, opacity: 0.7, curveness: 0.15 }, emphasis: { focus: "adjacency", lineStyle: { width: 2, color: t.signal } } }],
    };
  }, [lineage.data]);

  const s = tests.data;
  return (
    <>
      <PageHead title="Data quality" lede="The results of the dbt build that produced this data: every test, every model with its layer and contract, and how the models depend on each other. Warnings are known issues in the source data, kept visible rather than hidden." />
      <Kpis loading={tests.isPending} items={s && [
        { key: "total", label: "Tests run", value: count(s.total) },
        { key: "pass", label: "Passed", value: count(s.by_status.pass ?? 0) },
        { key: "warn", label: "Warnings", value: count(s.by_status.warn ?? 0), foot: <span>known source-data issues</span> },
        { key: "fail", label: "Failed", value: count((s.by_status.fail ?? 0) + (s.by_status.error ?? 0)) },
      ]} />
      <Panel title="Lineage" sub="Seeds → staging → snapshots → intermediate → marts. Hover a model to highlight what feeds it and what it feeds; drag or scroll to move around.">
        <Async q={lineage} height={520}>{() => <Chart option={graph} height={560} label="Graph of dbt models and their dependencies" />}</Async>
      </Panel>
      <Panel flush title="Tests" sub={s ? Object.entries(s.by_kind).map(([k, v]) => `${v} ${k}`).join(" · ") : undefined}
        actions={<><Seg label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, { value: "warn", label: "Warnings" }, { value: "pass", label: "Passed" }]} /><ExportButton name="dbt-tests" rows={rows as unknown as Record<string, unknown>[]} /></>}>
        <Async q={tests} height={400}>{() => (<>
          <DataTable data={showAll ? rows : rows.slice(0, 15)} columns={tcols} caption="dbt test results" />
          {rows.length > 15 && <div className="pager"><span>{showAll ? `All ${rows.length}` : `15 of ${rows.length}`}</span><button type="button" className="btn" onClick={() => setShowAll((v) => !v)}>{showAll ? "Show fewer" : "Show all"}</button></div>}
        </>)}</Async>
      </Panel>
      <Panel flush title="Model catalog" sub="Generated from the dbt manifest.">
        <Async q={models} height={400}>{(m) => <DataTable data={m as unknown as ModelRow[]} columns={mcols} caption="dbt models" />}</Async>
      </Panel>
    </>
  );
}
