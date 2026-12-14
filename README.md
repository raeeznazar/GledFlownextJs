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
- **Zod 4** validation, **jose** (JWT) and **argon2** (passwords) for auth, **exceljs** for exports and bulk import
- **Zustand** (persisted auth store) + **TanStack Query** (server state) + **Axios** on the client
- **Vitest** for unit and integration tests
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

| Command                           | Purpose                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------- |
| `npm run dev` / `build` / `start` | Next.js dev server, production build, production server                         |
| `npm run lint`                    | ESLint                                                                          |
| `npm test`                        | Unit tests (`src/**/*.spec.ts`, no database)                                    |
| `npm run test:integration`        | DB-backed API tests (`*.integration.test.ts`); needs a seeded `*_test` database |
| `npm run test:db:clean`           | Remove test data from the test database                                         |
| `npm run contract:emit`           | Re-emit the Prisma contract after editing `contract.prisma`                     |
| `npm run idempotency:purge`       | Delete expired idempotency keys                                                 |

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
.claude/skills/            codeReview.md (quality rubric), code-quality, list-pagination, prisma-8
CLAUDE.md                  instructions for Claude Code (read this before changing code)
```
