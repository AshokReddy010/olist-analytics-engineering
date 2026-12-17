import spec from "../../openapi.json";
import { PageHead, Panel } from "@/components/ui";
import { isSnapshot } from "@/api/client";

interface Op { method: string; path: string; summary: string; tag: string }
const OPS: Op[] = Object.entries(spec.paths as Record<string, Record<string, { summary?: string; tags?: string[] }>>)
  .flatMap(([path, methods]) => Object.entries(methods).map(([method, o]) => ({ method: method.toUpperCase(), path, summary: o.summary ?? "", tag: o.tags?.[0] ?? "other" })));
const TAGS = [...new Set(OPS.map((o) => o.tag))];

const FLOW = [
  { name: "Olist CSVs", detail: "e-commerce and marketing-funnel public tables, 2016–2018" },
  { name: "dbt + DuckDB", detail: "staging, snapshots (SCD2), intermediate, marts; 116 tests, contracts" },
  { name: "Semantic layer", detail: "MetricFlow metrics, defined once" },
  { name: "Serving build", detail: "read-only DuckDB, models and forecast pre-computed" },
  { name: "FastAPI", detail: "40 typed endpoints, OpenAPI" },
  { name: "This app", detail: "React, TypeScript, generated API types" },
];

export default function About() {
  return (
    <>
      <PageHead title="About this project" lede="A portfolio project by Ashok Reddy Bhimavarapu: an analytics product built the way a data team would build it, from raw data to a tested pipeline, a governed metric layer, an API and this app." />
      <Panel title="How the data flows">
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
          {FLOW.map((f, i) => (
            <li key={f.name} style={{ border: "1px solid var(--line)", borderTop: `3px solid ${i === FLOW.length - 1 ? "var(--signal)" : "var(--accent)"}`, borderRadius: 8, padding: 12, background: "var(--surface-2)" }}>
              <strong style={{ fontWeight: 600 }}>{i + 1}. {f.name}</strong><p className="muted small">{f.detail}</p>
            </li>
          ))}
        </ol>
      </Panel>
      <div className="grid g-2">
        <Panel title="What it demonstrates">
          <div className="prose small">
            <p><strong>Data modelling.</strong> Facts and dimensions with surrogate keys; seller history as a type-2 slowly changing dimension with point-in-time joins, so a seller moving state does not rewrite past regional sales.</p>
            <p><strong>Quality and governance.</strong> Generic, singular and unit tests, enforced model contracts, a custom reconciliation test, exposures, a metrics catalog with generated SQL, and the test results shown in the app.</p>
            <p><strong>Engineering.</strong> Strict TypeScript with types generated from the API spec, so a breaking backend change fails the build; integration tests that reconcile API numbers with the semantic layer; Docker, CI and deployment.</p>
            <p><strong>Analysis.</strong> RFM segmentation, cohort retention, a lead-scoring model validated on later leads, a damped-trend forecast with a back-test, and a delivery what-if.</p>
          </div>
        </Panel>
        <Panel title="Honest notes about the data">
          <div className="prose small">
            <p>Olist publishes one snapshot of seller profiles, so the seller location changes behind the SCD2 example are simulated with a fixed seed (182 sellers, 184 changes) and labelled as such.</p>
            <p>Products have no names in the public data, only ids and categories. Review comments are in Portuguese.</p>
            <p>The data ends in August 2018. The forecast is a back-test of the method, and the what-if shows an association between delivery timing and reviews, not proof of cause.</p>
            <p>775 orders were cancelled or unavailable before any item was recorded; they appear with no items.</p>
          </div>
        </Panel>
      </div>
      <Panel title={`API reference (${OPS.length} endpoints)`} sub={isSnapshot ? "This is a static preview; run the app to call the API." : "Interactive documentation with request examples is at /docs."}
        actions={isSnapshot ? undefined : <a className="btn" href="docs" target="_blank" rel="noreferrer">Open interactive docs</a>}>
        <div className="grid g-2">
          {TAGS.map((tag) => (
            <section key={tag}>
              <h3 style={{ marginBottom: 6, textTransform: "capitalize" }}>{tag}</h3>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }} className="small">
                {OPS.filter((o) => o.tag === tag).map((o) => (
                  <li key={o.method + o.path} style={{ display: "grid", gridTemplateColumns: "48px minmax(0, 1fr)", gap: 8 }}>
                    <span className={`badge ${o.method === "GET" ? "info" : "warn"}`}>{o.method}</span>
                    <span style={{ minWidth: 0 }}><code style={{ overflowWrap: "anywhere" }}>{o.path}</code>{o.summary && <span className="muted"> · {o.summary}</span>}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Panel>
      <p className="muted small">Source code: github.com/AshokReddy010/olist-analytics-engineering · Data: Olist Brazilian E-Commerce public dataset (CC BY-NC-SA 4.0).</p>
    </>
  );
}
