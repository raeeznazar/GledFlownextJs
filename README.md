# Gled Flow — Business OS

An admin console for printing, LPG and retail operations: transactions, customers, categories,
staff & permissions, and analytics. Built in Next.js (App Router) from the
[Gled Flow Figma design](https://www.figma.com/design/JIJPWgtHcEZHv5P4lzL8iJ/Gled-Flow-website-design),
on a PostgreSQL-backed API.

## Stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript** (strict, no `any`)
- **Tailwind CSS v4** with CSS-variable design tokens (`src/app/globals.css`) and light/dark
  theming via `next-themes`
- **Prisma 8** (`@prisma/orm-postgres`) on **PostgreSQL 15+**; schema in `src/prisma/contract.prisma`
- **Zod 4** validation, **jose** (JWT) and **argon2** (passwords) for auth, **exceljs** for exports
- **Zustand** (persisted auth store) + **TanStack Query** (server state) + **Axios** on the client
- **Vitest** for unit and integration tests
- **OpenAPI 3.1 / Swagger UI** generated from the Zod schemas (being introduced, see [API docs](#api-docs))
- Every API response uses one envelope: `{ success, data, meta: { requestId, ... } }`

## Getting started

```bash
npm install
cp .env.example .env     # set DATABASE_URL and JWT_SECRET (see comments in the file)
npm run contract:emit    # generate the Prisma contract
npm run seed             # seed the permission catalog and system roles
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server, production build, production server |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (`src/**/*.spec.ts`, no database) |
| `npm run test:integration` | DB-backed API tests (`*.integration.test.ts`); needs a seeded `*_test` database |
| `npm run test:db:clean` | Remove test data from the test database |
| `npm run contract:emit` | Re-emit the Prisma contract after editing `contract.prisma` |
| `npm run idempotency:purge` | Delete expired idempotency keys |

Each business runs its own deployment and its own database, so there is no tenant or
`business_id` anywhere. Never point the integration tests or fixture seeds at the dev database;
they refuse a `DATABASE_URL` that does not contain "test".

## Project structure

```
src/
  app/                     routes (App Router); API route handlers under app/api/**
  components/              ui/ primitives, layout/ shell, features/<domain>/ screens
  hooks/                   TanStack Query hooks per domain
  services/                axios calls + typed request/response shapes per domain
  stores/                  Zustand stores (auth)
  lib/
    common/                http envelope, ApiError, validation, pagination, config, audit
    auth/                  JWT, passwords, require-auth / require-permission, rate limiting
    <domain>/              schemas -> service -> repository -> mapper (items, transactions,
                           customers, categories, users, permissions, dashboard)
  prisma/                  contract.prisma, db client, seeds, SQL
migrations/                generated database migrations
postman/                   one Postman collection per API module
src/lib/openapi/           OpenAPI registry and document builder; per-domain specs live in
                           src/lib/<domain>/openapi.ts
.claude/skills/            codeReview.md (quality rubric), code-quality, list-pagination, prisma-8
CLAUDE.md                  instructions for Claude Code (read this before changing code)
```

## API status

Real, Prisma-backed modules: auth, users, roles, permissions, transactions (with export and
idempotency keys), categories, subcategories, items, customers, dashboard summary, lookups,
analytics (summary, trends, breakdown, items, insights), reports and audit logs, and the Phase 2 notifications foundation (NTF-01..05: in-app inbox and
Expo device registration; no generation or push delivery yet, spec D-36).

No routes remain on an in-memory mock: staff uses the real `users`/`roles`/`permissions` APIs and the
analytics pages use `analytics/{summary,trends}` and `customers`.

### API docs

The OpenAPI spec is generated from the same Zod schemas the routes validate with, so it cannot
drift from the code. `GET /api/docs` returns the JSON; `/api-docs` renders Swagger UI. Both are
disabled unless the docs env flag is set (see `.env.example`). A unit test fails if any
`src/app/api/**/route.ts` handler is missing from the document. Until the generator lands, use the
Postman collections in `postman/`.

### Reports (`GET /api/v1/reports/:reportType[/export]`)

`revenue | expense | profitability`; query `datePreset` or `dateFrom`+`dateTo`, `compare`,
`granularity` (default automatic); export adds `format=csv|xlsx|pdf`. Needs `report:view` /
`report:export`. Reports hold no SQL of their own: `src/lib/reports/report.service.ts` composes the
analytics services, so figures always match Analytics. Per-item profit is only reported when item
cost snapshots are approved (`ANALYTICS_COST_ENABLED`, D-15); otherwise that section is marked
`COST_DATA_UNAVAILABLE`. Async exports (EXP-01/02) are Phase 2 and not built.

### Audit logs (`GET /api/v1/audit-logs`)

Read-only search of the `audit_logs` table; needs `audit:view`. Query: `page`, `limit`,
`entityType`, `entityId`, `actorId`, `action`, `startDate`, `endDate` (YYYY-MM-DD, business
timezone), `sortOrder` (default `desc`); invalid values are 422. The spec's coarse `action` /
`entityType` values map onto the codes the modules store (`src/lib/audit-logs/constants.ts`); each
row returns the spec value as `action` and the stored code as `event`. `oldValue` / `newValue` come
from the stored `changes`, and secrets are redacted before serialising.

### Lookups (`GET /api/lookups`)

Bootstrap data for dropdowns (enums, analytics options, active payment methods, active category
tree, and staff options for callers with `user:manage`). The body carries a content-hash
`version`, also sent as the `ETag`; the response is `Cache-Control: private, no-cache`.
Client: call once after login, keep the body and ETag in the TanStack Query cache, and
revalidate with `If-None-Match` (304 = keep the cached copy, 200 = replace it). Invalidate the
`["lookups"]` query after category, subcategory or payment-method changes.

### Global search (`GET /api/search?q=&limit=`)

Grouped results (`transactions`, `customers`, `items`, `users`), `limit` per group (default 5,
max 20), `q` 2-100 characters. A group is returned (possibly empty) only if the caller holds its
permission (`transaction:view_own|view_all` with own-scope enforced, `customer:view`,
`item:view`, `user:manage`) and is never queried otherwise. Substring matching uses PostgreSQL
trigram (GIN) indexes, so the migration needs the `pg_trgm` extension. Index checks:
`src/prisma/sql/search-verification.sql`.

## Contributing / code quality

All code, including AI-generated code, is held to `.claude/skills/codeReview.md` (minimum review
score 8.0 / 10) and the repo-specific overrides at the end of that file. Claude Code reads it
automatically through `CLAUDE.md`. Add or update tests with every change, and update the matching
Postman collection and the domain's `openapi.ts` when an endpoint changes.

## Screens implemented

Login, Dashboard, Transactions (list + Add Transaction), Customers (list + details + Add
Customer), Categories (list + New Category), Staff & Access (list + Permissions editor + Add
Staff), Analytics (Overview + Sales). Products & Services, Reports, and Settings have no
corresponding screens in the Figma file; Settings is built out with real, working functionality
(account summary, theme toggle, logout) and the other two are clearly-labeled placeholders (see
below).

## Deviations from the Figma reference

The Figma reference models a few things the underlying data model doesn't (yet) support. Rather
than fake non-functional UI, each of these was adapted to what the app can actually do, and is
called out here:

- **Transactions — dropped "Status" column.** The data model has no completed/cancelled status
  on a transaction; only `type` (income/expense) is tracked.
- **Refunds.** The "Add Transaction" form's Income/Expense/Refund toggle maps "Refund" to
  `type: "expense"` with a "Refund —" note prefix, since the model only has two transaction
  types.
- **Customer Details — "Outstanding" → "Status".** No running balance/credit-terms field exists
  on a customer, so the fourth KPI card shows the customer's active/inactive status instead.
- **Categories — no subcategory hierarchy.** Categories are flat income/expense tags applied
  directly to transactions. The Figma "New Category" screen's dynamic subcategory list was
  replaced with a required Type (income/expense) toggle and a color-swatch picker — both of
  which the data model actually uses.
- **Permissions.** The drawer renders the real permission catalog (`GET /permissions/catalog`) grouped
  by module, with dependency handling and locked operational permissions for intelligence roles.
- **Sales Analytics.** Charts the real weekly `analytics/trends` series and the top customers list
  from `customers`, not the daily/per-product-unit data in the Figma screen.
- **Logo/brand mark.** The real Figma logo asset couldn't be fetched in this environment
  (network egress to `figma.com` asset URLs is blocked here), so an original inline-SVG mark was
  designed in its place.
- **Products & Services / Reports.** No screens for these exist in the Figma file, and their
  implied functionality (a product catalogue with pricing/stock, exportable reports) has no
  backing data model. Both ship as clearly-labeled "coming soon" states rather than fabricated
  functionality.

## Business profile and payment methods (spec section 12)

- `GET|PATCH /api/business`, `POST /api/business/setup` (BIZ-01..03) and `/api/payment-methods`
  (PAY-01..05) all require `settings:manage`. `business_settings` is a singleton row created at
  deployment; BIZ-03 only works while `setup_completed = false` (otherwise 409 `BUSINESS_ALREADY_SETUP`).
- `payment_methods` has an immutable, unique `code` (`^[a-z0-9_]{2,50}$`) and an optional `description`;
  the API exposes `isActive` over the `status` column. Methods are never deleted; inactive ones stay
  in history and are refused for new transactions. `usageCount` = transactions that reference the
  method, every status except `draft`.
- BIZ-04 (logo upload) and BIZ-05 (public profile) are P2 and not implemented (no file storage yet).
  `business_settings.logo_url` exists and is returned as `null`.
- The migration `add_payment_method_code_business_logo` backfills `code` from each existing name
  (slug, numeric suffix on collision) before making it NOT NULL.

## Day closing (`/api/day-closings`)

A closing is an immutable snapshot of one business day (business timezone). Expected cash is the
payment method whose immutable `code` is `cash` (name is only a fallback). Once a day is closed,
creating, editing, refunding or cancelling a transaction dated on that day is rejected with
`409 DAY_CLOSED`, so the stored closing cannot drift from the ledger. Edits to names, currency or
timezone (categories, items, customers, payment methods, business profile) drop the cached
dashboard and analytics responses.

## Push devices (`/api/devices`)

A user may hold at most `NOTIFICATIONS_MAX_DEVICES_PER_USER` (default 10) active devices. A further
new device is refused with `409 DEVICE_LIMIT_REACHED`; refreshing a device the user already holds
is always allowed. The check runs under a row lock on the user, so concurrent registrations cannot
race past the limit.
