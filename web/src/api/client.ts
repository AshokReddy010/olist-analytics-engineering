import createClient from "openapi-fetch";
import type { paths } from "./schema";

/** Raised for any non-2xx answer; carries the API's own message so the UI can show it. */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Snapshot mode: when the page carries <meta name="olist-snapshot" content="data.json"> (or <html data-snapshot>), every GET is answered from a recorded
 * file instead of the server. That lets the same build run as a static preview with no backend.
 */
let snapshot: Promise<Record<string, unknown>> | null = null;
export const SNAPSHOT_GAP = "The preview includes every filter on its own, over the preset periods. Combinations of filters and custom dates work in the live app.";
const snapshotUrl = typeof document !== "undefined"
  ? (document.querySelector<HTMLMetaElement>('meta[name="olist-snapshot"]')?.content ?? document.documentElement.dataset.snapshot)
  : undefined;

export function snapshotKey(url: URL): string {
  const params = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  const query = new URLSearchParams(params).toString();
  return url.pathname.replace(/^.*\/api\//, "/api/") + (query ? `?${query}` : "");
}

/** Loads the recording: plain JSON, gzip (starts with 0x1f 0x8b), or gzip written as base64 text. */
async function loadSnapshot(url: string): Promise<Record<string, unknown>> {
  let bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  if (bytes[0] !== 0x7b && bytes[0] !== 0x1f) {
    const b64 = new TextDecoder().decode(bytes).trim();
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  }
  let text: string;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(bytes);
  }
  return JSON.parse(text) as Record<string, unknown>;
}

async function snapshotFetch(input: Request): Promise<Response> {
  snapshot ??= loadSnapshot(snapshotUrl!);
  const data = await snapshot;
  const url = new URL(input.url);
  const key = input.method === "POST" ? `POST ${snapshotKey(url)} ${await input.text()}` : snapshotKey(url);
  if (key in data) return new Response(JSON.stringify(data[key]), { headers: { "content-type": "application/json" } });
  return new Response(JSON.stringify({ detail: SNAPSHOT_GAP }),
    { status: 404, headers: { "content-type": "application/json" } });
}

export const client = createClient<paths>({
  baseUrl: typeof window !== "undefined" ? window.location.origin + window.location.pathname.replace(/[^/]*$/, "").replace(/\/$/, "") : "",
  ...(snapshotUrl ? { fetch: snapshotFetch } : {}),
});

/** Unwraps an openapi-fetch result: returns the data or throws an ApiError with the server's message. */
export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await call;
  if (error !== undefined || data === undefined) {
    const detail = (error as { detail?: unknown } | undefined)?.detail;
    const message = typeof detail === "string" ? detail : Array.isArray(detail) ? "Some of the inputs are not valid." : response.statusText;
    throw new ApiError(response.status, message || "Request failed");
  }
  return data;
}

export const isSnapshot = Boolean(snapshotUrl);
