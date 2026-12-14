# Gled Flow — Claude Code instructions

@AGENTS.md

Gled Flow is a business admin console (transactions, customers, categories, items, staff and
permissions, dashboard) built on Next.js App Router with a PostgreSQL-backed API.

## Before you write any code (mandatory)

1. **Read `.claude/skills/codeReview.md` first.** It is the quality bar for this repo, and every
   change is expected to score **8.0 / 10 or higher** against it. Do not wait for a review request:
   generate code that already passes it.
2. Read its **"Project overrides"** section (at the end of that file). Where the generic rules
   conflict with this repo, the overrides win.
3. Read the Next.js guide in `node_modules/next/dist/docs/` for any Next.js API you touch
   (see AGENTS.md; this Next.js version has breaking changes).
4. For a list endpoint, also follow `.claude/skills/list-pagination/SKILL.md`.
5. For Prisma work, use the `prisma-8` skill. This is Prisma 8 (`@prisma/orm-postgres`,
   `contract.prisma`), not `@prisma/client`.

## Before you finish any code task

Self-review the diff against `codeReview.md` as if you were the reviewer: security first, then
bugs, performance, patterns, tests, readability, naming, formatting. Fix what you find. Then run:

```bash
npx tsc --noEmit        # types
npm run lint            # eslint
npm test                # unit tests (src/**/*.spec.ts)
```

Run `npm run test:integration` when you change routes, repositories or SQL (see Testing). State in
your final message anything you could not run.

## Architecture

Two layers coexist; know which one you are in.

| Area | Status |
|---|---|
| Auth, users, roles, permissions, transactions, categories, subcategories, items, customers, `dashboard/summary`, `analytics/{summary,trends,breakdown,items,insights}`, `reports/:type` (+ `/export`), `day-closings`, `business` (BIZ-01..03), `payment-methods` (PAY-01..05) | **Real**: Prisma 8 + PostgreSQL |

```
src/app/api/**          thin route handlers: handleRoute(req, [permissions], ctx => ...)
src/lib/transactions/   import-*.ts + import.service.ts: bulk .xlsx import (TXN-09/10). Two templates (Expenses/
                        Income sheets; the sheet name sets the type, `type` column optional). All-or-nothing in one DB
                        transaction: prepareIncome/prepareExpense validate every row, then insertIncome/
                        insertExpense write; ?dryRun=true stops after validation (no counter lock); import-master-data.ts creates categories/subcategories/customers (by name) the sheet names that do
                        not exist (needs category:create / customer:create, same audit, rolled back with the import and in dry runs); import-dedupe.ts claims each file's
                        content (advisory lock + idempotency_keys row) so the same file cannot import twice while its
                        transactions still exist
src/lib/reports/        report.service.ts builds RPT-01 from the analytics services only (no SQL of its own);
                        render-{csv,xlsx,pdf}.ts + export.service.ts serve RPT-02 from the same document
src/lib/<domain>/       schemas.ts (Zod) -> <domain>.service.ts -> repository.ts -> mapper.ts
                        constants.ts (as-const enums, error codes, permissions), errors.ts
src/lib/common/         http (handleRoute, success, failure), errors (ApiError), validation,
                        pagination, config (env tunables), audit, db-helpers
src/proxy.ts            page pre-filter: no refresh_token cookie -> /login?next=... (presence only, not validated)
src/lib/auth/           jwt, password (argon2), require-auth, require-permission, rate-limit,
                        safe-next-path (open-redirect-safe `next`)
src/prisma/             contract.prisma (source of truth), db.ts, seed*.ts, sql/
src/components, hooks, services, stores   React UI: TanStack Query hooks -> axios services
                        shadcn (components.json, base-nova) is installed for new primitives; `npx shadcn add <x>`
                        overwrites ui/Button.tsx and writes `from "cn"` imports: restore Button, use `@/lib/utils`
migrations/             generated migrations; never hand-edit one that has been merged
postman/                one collection per API module; update it when an endpoint changes
```

Route handlers stay thin: validate with Zod (`parseBody` / `parseQuery`), delegate to a service,
return `success(...)`. Business rules live in the service, DB access in the repository.

## Project rules (these override generic habits)

- **One database per business.** No `business_id`, tenant filters or business switching. Never
  add them, and ignore the multi-tenant rule in the generic review file.
- **Never run tests or seeds against the dev database** (`gled_flow`). Integration tests and
  fixture seeds use `gled_flow_txn_test`; the suites refuse a `DATABASE_URL` without "test".
- **Never read, print or commit `.env`.** New config goes in `.env.example` with a comment and a
  default, and is read through `src/lib/common/config.ts`, not scattered `process.env` calls.
- **Money is a decimal string** (`formatMoney`, `decimal.js`), never a JS `number`.
- **Errors:** throw `ApiError` (or a domain subclass/helper such as `badRequest`,
  `validationFailed`). `handleRoute` maps them to the envelope. Never leak raw DB errors.
- **Response envelope:** `{ success, data, meta: { requestId, ... } }` via `success()` / `failure()`.
- **Permissions** are checked server-side in `handleRoute`; own-vs-all record scope is derived
  from the caller's permissions, never from a client parameter.
  Expenses are governed by `expense:*` (view_own/view_all/create/edit/cancel/delete); incomes and
  refunds by `transaction:*`. The shared `/api/transactions` endpoints check the row's type
  (`scope.service.ts`: `assertCan`, `resolveAccess`).
- **Audit** sensitive writes through `audit.service.ts`.
- **Prisma changes:** edit `contract.prisma`, run `npm run contract:emit`, and ship a migration.
- Use the `@/` alias for `src/`. Use the shared `logger`, not `console.*`.

## Testing

- Unit tests: `src/**/*.spec.ts`, colocated, run with `npm test` (no DB, mock boundaries).
- Integration tests: `src/**/*.integration.test.ts`, run with `npm run test:integration` against a
  seeded `*_test` database (`npm run seed`, `npm run test:db:clean` to reset).
- New service/utility logic ships with unit tests in the same change. New or changed endpoints
  ship with an integration test (follow `src/app/api/items/items.integration.test.ts`).

## Memory and docs

When you change architecture, commands, env vars or conventions, update this file and `README.md`
in the same change. Keep both short and current; delete outdated statements rather than append.
