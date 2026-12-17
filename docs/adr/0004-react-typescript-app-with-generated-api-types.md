# ADR 0004: A React and TypeScript app with types generated from the API

Status: accepted (v3.0.0)

## Context
The v2 site was five hand-written pages in plain JavaScript. Growing it into an app for running the marketplace
(13 pages, shared filters, tables with server-side paging, drawers, a scoring form, search) in the same style would
have meant hand-maintaining many response shapes in untyped code, where an API change surfaces only as a blank chart.

## Decision
- **React 19 with strict TypeScript, built by Vite.** Pages are lazy-loaded; charts (ECharts, tree-shaken) are a
  separate chunk.
- **Types come from the API.** `scripts/export_openapi.py` writes the OpenAPI spec to `web/openapi.json`;
  `openapi-typescript` turns it into `src/api/schema.d.ts`, and `openapi-fetch` types every call against it. CI
  regenerates both and fails on any difference, so the contract between backend and frontend is checked on every PR.
- **Server state in TanStack Query**, with long stale times because the data changes only when the pipeline runs.
- **Global filters in the URL** (date range, state, category, payment type), so every view can be bookmarked and
  shared, and the back button works.
- **Hash routing.** The same build is served by FastAPI's static mount, by the container on Render and as a static
  preview with recorded responses; hash routes work in all three without server rewrites.
- **Design tokens in CSS variables** (navy, steel and amber; light and dark), read by the chart wrapper so charts
  follow the theme.
- **Tests at three levels:** Vitest for formatting and helpers, API integration tests for the numbers, Playwright with
  axe for every page on desktop and phone plus the main user flows.

## Consequences
- The frontend now needs Node in development, CI and the image (a separate build stage); the runtime image still
  contains only Python, the built files and the database.
- A backend change that alters a response must be followed by regenerating the types; CI says so when it is missed.
- Hash URLs (`/#/sellers`) are less tidy than path URLs. Moving to path routing later needs a fallback route in
  FastAPI and in any static host.
