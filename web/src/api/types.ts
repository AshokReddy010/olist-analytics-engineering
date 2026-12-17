import type { components } from "./schema";

/** Shorthand for a response model from the generated OpenAPI types. */
export type Schema<K extends keyof components["schemas"]> = components["schemas"][K];
