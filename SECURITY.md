# Security

Olist Marketplace Intelligence is a portfolio project on the public Olist e-commerce dataset, which Olist published
with customer and seller identities already anonymised. The live app is read-only.

## Reporting a problem

Please report a vulnerability privately through GitHub's
[security advisory form](https://github.com/AshokReddy010/olist-analytics-engineering/security/advisories/new)
rather than in a public issue. I aim to reply within a week.

## What is in place

- **API:** read-only, serving a DuckDB database opened read-only, with typed and validated parameters on every
  endpoint.
- **Supply chain:** `pip-audit` on the API's runtime packages and `npm audit` on the web app on every pull request
  and every week ([security.yml](.github/workflows/security.yml)), CodeQL static analysis for Python and
  TypeScript, and weekly Dependabot updates that must pass the full test suite before merging.
- **Secrets:** none in the repository; the deploy hook lives only in GitHub Actions secrets.
