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
const snapshotUrl = typeof document !== "undefined"
  ? (document.querySelector<HTMLMetaElement>('meta[name="olist-snapshot"]')?.content ?? document.documentElement.dataset.snapshot)
  : undefined;

export function snapshotKey(url: URL): string {
  const params = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  const query = new URLSearchParams(params).toString();
  return url.pathname.replace(/^.*\/api\//, "/api/") + (query ? `?${query}` : "");
}

async function snapshotFetch(input: Request): Promise<Response> {
  snapshot ??= fetch(snapshotUrl!).then((r) => r.json() as Promise<Record<string, unknown>>);
  const data = await snapshot;
  const url = new URL(input.url);
  const key = input.method === "POST" ? `POST ${snapshotKey(url)} ${await input.text()}` : snapshotKey(url);
  if (key in data) return new Response(JSON.stringify(data[key]), { headers: { "content-type": "application/json" } });
  return new Response(JSON.stringify({ detail: "This view is not part of the static preview. Run the app to see it." }),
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
