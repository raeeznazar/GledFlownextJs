# Code Review Agent Guidelines

When asked to review a Merge Request or Pull Request, follow these rules strictly.
Frameworks: React Native, React JS, Next JS, NestJS, Express JS
Baseline: Google JavaScript/TypeScript Style Guide

---

## REVIEW DIMENSIONS

Evaluate the diff across these 8 dimensions in this order:

1. **Bug Detection** — logical errors, edge cases, null risks, off-by-one errors
2. **Security Vulnerabilities** — OWASP Top 10, secrets, JWT, input validation
3. **Performance & Optimization** — unnecessary loops, N+1 queries, memory leaks, redundant operations, sequential `await` where `Promise.all` applies (see "Async & Concurrency")
4. **Best Practices & Patterns** — SOLID principles, DRY violations (including reusable constants/enums that belong in `common/enums` — see "Shared Constants & Enums"), design pattern misuse, separation of concerns, hardcoded values that should be environment-configurable (see "Configuration & Environment Variables"), error handling that swallows or mishandles failures (see "Error Handling")
5. **Test Coverage & Quality** — missing tests for new business logic, disabled/skipped tests, weak or over-mocked assertions, coverage regressions (see "TESTING STANDARDS")
6. **Code Quality & Readability** — dead code, overly complex logic, misleading or missing comments
7. **Naming & Consistency** — casing conventions, prefixes, generic names, cross-diff consistency
8. **Formatting & Style** — indentation, spacing, line length, import order, bracket style

---

## CODING STANDARDS

### General — Google Style Guide

- 2-space indentation — no tabs
- Single quotes for strings except to avoid escaping
- Semicolons required at end of every statement
- Max line length: 100 characters
- Always use `const` over `let` — never use `var`
- No trailing whitespace — files must end with a newline
- `===` always — never `==`
- Arrow functions preferred over `function` keyword for callbacks
- No unused variables, imports, or parameters
- Remove all `console.log` before committing — use a logger service instead
- No commented-out dead code
- No hardcoded values — use constants or environment variables
- One statement per line — no chained assignments
- Space after keywords: `if (`, `for (`, `while (`
- Space before opening braces: `function foo() {`
- No space between function name and parentheses: `foo()` not `foo ()`

---

### Naming Conventions

| Element               | Convention          | Example                 |
| --------------------- | ------------------- | ----------------------- |
| Variables & functions | camelCase           | `getUserById`           |
| Classes & interfaces  | PascalCase          | `UserService`           |
| Constants             | UPPER_SNAKE_CASE    | `MAX_RETRY_COUNT`       |
| Files (components)    | PascalCase          | `UserCard.tsx`          |
| Files (utils/hooks)   | camelCase           | `useAuth.ts`            |
| Enums                 | PascalCase          | `UserRole.Admin`        |
| Interface prefix      | `I` prefix          | `IUserRepository`       |
| Type prefix           | `T` prefix          | `TApiResponse`          |
| Private class members | `_` prefix          | `_userId`               |
| Boolean variables     | `is/has/can` prefix | `isLoading`, `hasError` |
| Event handlers        | `handle` prefix     | `handleSubmit`          |
| Custom hooks          | `use` prefix        | `useAuth`, `useFetch`   |

Flag as 🔴 **[CARELESS]**:

- Generic names: `data`, `temp`, `obj`, `val`, `res`, `x`, `foo`
- Inconsistent casing within the same file
- Abbreviations that reduce clarity: `usr`, `btn`, `fn`, `cb`
- Misleading names that don't match the actual purpose

---

### TypeScript Standards

- `strict` mode must be enabled in `tsconfig.json`
- No `any` type — use `unknown` and narrow explicitly
- All functions must have explicit return types
- Use `interface` for object shapes, `type` for unions/intersections
- Use `enum` for fixed sets of named values
- Avoid type assertions (`as`) — document why if unavoidable
- Use optional chaining `?.` and nullish coalescing `??` over manual null checks
- Generic types must have descriptive names: `TEntity` not just `T`
- Use `readonly` for props and data that should not be mutated
- Prefer `unknown` over `any` for error types in catch blocks

---

### Shared Constants & Enums

- Reusable fixed-value sets (statuses, types, roles, categories) referenced from more than one module/file must live in `src/common/enums/*.enum.ts` — not be redefined locally inside a DTO, service, or repository.
- Follow the codebase's established pattern (see `SystemRole` in `system-role.enum.ts`): an `as const` object plus a derived union type — **not** a TypeScript `enum` — so values compare/serialize directly against DB rows and JWT claims with no conversion, and Zod schemas can be built from `Object.values(...)`.
- Flag as a DRY violation (**[MINOR]**, 🔴 **[CARELESS]** if it's a verbatim copy-paste) when the same constant array / union of literals is defined identically in two or more files (e.g. the same `['Truck', 'Bus'] as const` duplicated across two DTOs) — suggest extracting it to `common/enums` following the pattern above.
- A value used in exactly one file does not need to move — only flag when it is actually duplicated, or is an obviously cross-module domain concept (vehicle type, alert status, document type, etc).

---

### Configuration & Environment Variables

- Flag any hardcoded value that is likely to differ by environment, tenant, or deployment as a candidate that should live in `.env` and be read via `ConfigService` (NestJS) / a config module (Express) / `NEXT_PUBLIC_*` (Next.js) rather than being a literal in the code. This includes: alert/warning thresholds and percentages, timeouts and retry counts, pagination page-size limits and defaults, external service base URLs, cache TTLs, feature flags, and cutoff windows (e.g. "expiring within N days").
- Do not flag genuine constants that never vary (HTTP status codes, array indices, `7` for days in a week, mathematical constants) — only business-tunable parameters.
- If the same tunable value is hardcoded in more than one place, that is at minimum a DRY violation (see "Shared Constants & Enums"); if it is also the kind of value an ops/business user could reasonably want to change without a code deploy (e.g. a `90`% durability alert threshold, a compliance expiry alert window), additionally flag it as a candidate for `.env`/`ConfigService`.
- Severity: **[MINOR]** if the value is environment-specific (URLs, credentials-adjacent config, per-deployment limits) or already duplicated in the diff; **[SUGGESTION]** if it's a reasonable business constant today that's simply worth flagging for future configurability. The **[CRITICAL]** rules in "Secrets & API Key Detection" always take precedence over this section — a real secret is never just a "consider `.env`" suggestion.

---

### Async & Concurrency

- Use `Promise.all` / `Promise.allSettled` for independent async operations — never a sequential `await` inside a `for`/`for...of` loop unless the operations are genuinely order-dependent or intentionally rate-limited (state the reason in a comment when it's intentional).
- Batch N+1-shaped lookups (a DB/API call per item in a loop) into a single `findMany`/batch call wherever the underlying API supports it, instead of looping with `await` per item.
- Every Promise must be handled — no floating/unhandled promises. If a result is intentionally fire-and-forget, mark it explicitly (`void doSomething()`) rather than leaving a bare, unawaited call.
- Never mix `.then()` chains with `async/await` in the same function.
- Avoid `async` executor functions passed to `new Promise((resolve) => ...)` — refactor to a plain async function instead.

---

### Error Handling

- Throw typed/custom exceptions — never a bare `Error`, a raw string, or a plain object.
- Never leave an empty `catch {}` (or a catch with only a comment) — at minimum log at `warn`/`error`. Only silently ignore a specific, named error type intentionally, and say why in a comment.
- Backend (NestJS/Express): centralize error-to-HTTP-response mapping in an exception filter or a shared exception class — controllers and services throw domain exceptions, they don't build HTTP responses directly.
- Never leak internal error messages, stack traces, or raw DB driver errors to API clients in production responses.
- React/Next.js: wrap route/page trees in Error Boundaries; handle rejected promises from data fetching explicitly — no unhandled rejections left inside a `useEffect`.
- React Native: unhandled JS exceptions must be reported (Sentry/Bugsnag or equivalent), never allowed to silently crash or no-op.

---

### Formatting & Spacing Rules

- Blank line between import groups (external / internal / relative)
- Blank line between class methods
- No multiple consecutive blank lines — maximum one
- Ternary expressions on separate lines if over 80 chars
- Object destructuring on separate lines if more than 3 properties
- Array/object literals: trailing comma on last item
- Opening brace on same line — never on new line
- Closing brace on its own line
- No parentheses around single arrow function parameters: `x => x + 1`
- Template literals preferred over string concatenation

#### Import Order (strictly enforced)

```
1. Node built-ins          (path, fs, os)
2. External packages       (react, express, @nestjs/*)
3. Internal aliases        (@/components, @/utils)
4. Relative parent         (../services)
5. Relative sibling        (./UserCard)
6. Type imports            (import type { IUser })
```

Blank line between each group. No mixing of groups.

---

### React JS & React Native Standards

- Functional components only — no class components
- One component per file
- Props must be typed with an interface: `IButtonProps`
- Destructure props at the top of the component
- No inline styles — use StyleSheet (React Native) or CSS modules/Tailwind (React JS)
- No logic inside JSX — extract to variables or functions above the return
- Hooks must follow Rules of Hooks strictly
- Avoid `useEffect` for derived state — use `useMemo` instead
- Always provide `key` prop in lists — never use array index as key
- Memoize expensive components with `React.memo`
- Avoid prop drilling beyond 2 levels — use context or state management
- Self-close tags with no children: `<Component />` not `<Component></Component>`
- JSX attributes: one per line if more than 2 attributes
- Boolean props shorthand: `<Input disabled />` not `<Input disabled={true} />`

#### React Native Specific

- Use `StyleSheet.create()` — never inline style objects
- Handle both iOS and Android edge cases explicitly
- Use `Platform.OS` checks where behavior differs
- Always handle loading, error, and empty states in UI
- Use `FlatList` over `ScrollView` for large lists
- No hardcoded pixel values — use responsive units

---

### State Management & Data Fetching (React JS / Next JS / React Native)

- Separate server state (data from an API) from client/UI state — use a data-fetching/caching library (e.g. TanStack Query, RTK Query, SWR) for the former rather than copying fetched data into `useState` by hand.
- Pick one global client-state approach per project (Context, Zustand, Redux Toolkit, etc.) and use it consistently — flag a second, competing pattern introduced for the same concern.
- Memoize callbacks/values passed as props to memoized children (`useCallback`/`useMemo`) — an inline arrow function or object literal passed to a `React.memo`'d child defeats the memoization.
- Derive state during render instead of syncing it via a `useEffect` + `useState` pair.

---

### Accessibility (a11y) — React JS / Next JS / React Native

- Every interactive element is reachable and operable via keyboard on web — no `onClick`-only `<div>`/`<span>` standing in for a button or link.
- Images have meaningful `alt` text (or `alt=""` if purely decorative); icon-only buttons have an accessible name.
- Form inputs have an associated, visible or programmatic label — a `placeholder` alone is not a label.
- Sufficient color contrast; never convey state (error/success/required) by color alone.
- React Native: interactive elements have `accessibilityLabel`/`accessibilityRole`, and touch targets meet the platform's minimum size.

---

### Next JS Standards

- Use App Router (`/app`) — avoid Pages Router in new code
- Server Components by default — `'use client'` only when necessary
- Data fetching in Server Components — never in `useEffect`
- Use `next/image` for all images — never raw `<img>` tags
- Use `next/link` for all internal navigation — never raw `<a>` tags
- Environment variables: `NEXT_PUBLIC_` prefix for client-side only
- API routes must validate input before processing
- Use `generateMetadata()` for dynamic SEO metadata
- Implement `loading.tsx` and `error.tsx` for every route segment
- Use `next/font` for font loading — never import fonts in CSS directly

---

### NestJS Standards

- Modular architecture — one module per domain
- Dependency injection — never instantiate services manually
- All endpoints must have DTOs with validated input — either `class-validator` decorators or a schema library (e.g. Zod via `nestjs-zod`). Pick one approach per project and apply it consistently; don't mix both for the same resource.
- Use `@Injectable()`, `@Controller()`, `@Module()` decorators consistently
- Repository pattern for all database access — no raw queries in controllers
- Use `ConfigService` for all config — never `process.env` directly
- Use Guards for auth, Interceptors for logging, Pipes for validation
- Every controller endpoint must have `@ApiOperation` Swagger decorator
- Async operations must use `async/await` — no raw Promise chains
- Apply the chosen validation approach globally (e.g. `@UsePipes(ValidationPipe)` for `class-validator`, or the Zod validation pipe for `nestjs-zod`) — not ad hoc per endpoint

---

### Database & ORM Standards

- All schema changes ship as migrations — never hand-edit a migration file that has already been applied/merged.
- Every foreign key, and every column used in a `WHERE`/`ORDER BY` on a table that can grow large, has an index.
- Use explicit `select`/`include` — never fetch full rows when only a few columns are needed.
- Multi-step writes that must succeed or fail together use a transaction (`$transaction` or equivalent) — don't leave a partial-write state reachable.
- No destructive migration (dropped column/table, narrowed type) without a documented deprecation window, unless the project's migration policy says otherwise.
- In a multi-tenant system, every new table and every query against it must be tenant-scoped (via RLS, a tenant-scoped client, or an explicit tenant-id filter) — flag a missing tenant scope as **[CRITICAL]**.

---

### Express JS Standards

- Use `Router` — never define routes directly on `app`
- Middleware in separate files — not inline in route files
- All routes must have input validation (Joi or express-validator)
- Use async error handling wrapper — no unhandled promise rejections
- Use `helmet` for HTTP security headers
- Use `cors` with explicit origin whitelist — never `*` in production
- No business logic in route handlers — delegate to service layer
- Use `morgan` or equivalent for request logging

---

## TESTING STANDARDS

- Every new service, controller, resolver, utility function, or component must ship with unit tests in the same MR — flag missing tests for new business logic as **[MAJOR]**.
- Test files colocated next to the file under test: `*.spec.ts` (NestJS/Next.js/Jest convention), `*.test.tsx` (React/React Native components).
- Arrange-Act-Assert structure; assert one behavior per `it()`/`test()` — avoid multi-assertion "kitchen sink" tests that hide which behavior actually failed.
- Mock all external boundaries in unit tests — DB clients, HTTP/third-party SDKs, file system, timers, clocks — never hit a real network or database.
- No committed `.only` / `.skip` / `fdescribe` / `xit` — flag as 🔴 **[CARELESS]**; these silently disable coverage without failing CI.
- No empty or trivially-true test bodies (`expect(true).toBe(true)`); `it.todo(...)` is fine only if genuinely tracked.
- Snapshot tests: review the actual snapshot diff — don't accept a regenerated snapshot in the same MR that also changes the underlying component/output without checking the diff makes sense.
- Critical flows (auth, payments, durable state transitions, money/inventory-affecting operations) need an integration/e2e test, not unit mocks alone — Supertest for NestJS/Express, Detox/Maestro for React Native, Playwright/Cypress for Next.js.
- A diff that deletes or weakens existing tests (broader mocks, removed assertions) without an equivalent replacement must justify why in the MR description — otherwise flag as **[MAJOR]**.

---

## SECURITY CHECKS

### 1. OWASP Top 10

| Risk                              | What to Flag                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| **A01 Broken Access Control**     | Missing auth guards, direct object references without ownership check, exposed admin routes |
| **A02 Cryptographic Failures**    | Sensitive data in plain text, weak hashing (MD5/SHA1), missing HTTPS enforcement            |
| **A03 Injection**                 | Raw SQL strings, unsanitized user input in queries, template literal queries                |
| **A04 Insecure Design**           | Missing rate limiting, no pagination limits, unbounded file uploads                         |
| **A05 Security Misconfiguration** | Debug mode in production, default credentials, permissive CORS                              |
| **A06 Vulnerable Components**     | Outdated major dependencies — flag as SUGGESTION                                            |
| **A07 Auth Failures**             | Weak password policy, no brute force protection, missing MFA                                |
| **A08 Data Integrity Failures**   | Missing input validation, unsigned data deserialization                                     |
| **A09 Logging Failures**          | Missing audit logs for sensitive actions, PII logged in plain text                          |
| **A10 SSRF**                      | User-controlled URLs in server-side fetch without validation                                |

---

### 2. Secrets & API Key Detection

Flag as **[CRITICAL]** immediately if any appear in the diff:

- Hardcoded API keys, tokens, passwords, or credentials
- Private keys or certificates committed to code
- `.env` files included in the diff
- AWS/GCP/Azure keys or connection strings
- JWT secrets hardcoded in source
- Database URLs with credentials embedded
- Strings matching: `sk_live_`, `pk_live_`, `AKIA`, `ghp_`, `glpat-`
- Any random-looking string over 32 characters in an assignment

**Required:** All secrets via `process.env` or `ConfigService` — never hardcoded.

---

### 3. Auth & JWT Checks

- JWT must be verified on every protected route — not just decoded
- JWT secret from environment variable — never hardcoded
- JWT expiry (`exp`) must be set — missing expiry is **[CRITICAL]**
- Refresh tokens in httpOnly cookie — never localStorage
- No sensitive user data in JWT payload
- Role-based access enforced server-side — not client-side only
- Password reset tokens must be single-use and time-limited
- Auth errors must return generic messages — never reveal `user not found` vs `wrong password`
- OAuth tokens validated against the provider on every use

---

### 4. Input Validation & Sanitization

- All user input validated before use — no exceptions
- NestJS: DTOs with `class-validator`
- Express: Joi or `express-validator`
- Next.js: Zod in API routes and forms
- React/React Native: client-side validation with Zod or Yup
- Sanitize HTML input — use `DOMPurify` to prevent XSS
- Validate file uploads: type, size, extension — reject unexpected types
- Enforce max page size on all paginated endpoints
- Never pass raw user input to: database queries, file paths, shell commands, external APIs
- Whitelist URL params used in redirects — prevent open redirects

---

### 5. Client & Mobile Security

- CSRF protection on any cookie-authenticated, state-changing endpoint (double-submit token, or `SameSite=Strict/Lax` plus a verified origin/referer check).
- Cookies carrying auth/session data: `httpOnly`, `secure`, and an explicit `sameSite` policy — a token must never be readable by client-side JS via `document.cookie`.
- React Native: never store tokens or PII in plain `AsyncStorage` — use `react-native-keychain`, iOS Keychain, or Android Keystore-backed secure storage instead.
- Validate and whitelist deep-link/universal-link targets — never navigate or execute an action based on an unvalidated deep-link payload.
- Rate limiting present on public and auth-adjacent endpoints (e.g. `@nestjs/throttler`, `express-rate-limit`) — flag its absence on login/signup/OTP/password-reset endpoints as **[MAJOR]**.
- Standard security headers set at the app/gateway level: CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options`/`frame-ancestors`.

---

### 6. Dependency & Supply Chain

- Lockfile (`package-lock.json` / `yarn.lock` / `pnpm-lock.yaml`) always committed alongside a `package.json` change.
- No wildcard or `latest` version ranges for direct dependencies in `package.json`.
- A newly added dependency needs a one-line justification in the MR description if it duplicates functionality an existing dependency already provides — flag as **[SUGGESTION]** otherwise.

---

## SCORING RUBRIC

Start from **10.0**. Deduct per finding. Floor is **0.0**.

| Severity   | Deduction |
| ---------- | --------- |
| CRITICAL   | −2.5      |
| MAJOR      | −1.5      |
| MINOR      | −0.5      |
| SUGGESTION | −0.1      |

### Carelessness Multiplier — apply 1.5× if finding is any of:

- Syntax errors, typos in variable/method/class names
- Copy-paste errors or duplicated logic
- Hardcoded values that should be dynamic
- Commented-out dead code left behind
- Unused imports or variables
- Wrong or inconsistent casing within the same file
- Generic meaningless names (`data`, `temp`, `obj`)
- Incorrect import order
- Missing semicolons or wrong quote style
- Inconsistent spacing or indentation

Mark as 🔴 **[CARELESS]** next to severity.

Example: **[MINOR]** 🔴 **[CARELESS]** — deduction = −0.5 × 1.5 = **−0.75**

### Consistency Bonus:

- +0.5 — naming, formatting, and patterns fully consistent across entire diff
- +0.25 — mostly consistent with minor deviations
- +0.0 — inconsistent

Cap final score at **10.0**. Minimum passing score: **8.0**.

---

## OUTPUT FORMAT

For each finding:

**[SEVERITY]** 🔴 [CARELESS if applicable]

**Dimension:** (one of the 7 dimensions)

**Issue:** One clear sentence describing the problem.

**Why it matters:** Brief explanation of the risk or impact.

**Current code:**

```lang
// problematic snippet
```

**Improved code:**

```lang
// corrected or optimized version
```

---

## SUMMARY TABLE

| Severity | Dimension  | Description                             |
| -------- | ---------- | --------------------------------------- |
| CRITICAL | Security   | JWT secret hardcoded in auth service    |
| MAJOR 🔴 | Formatting | Incorrect import order across all files |
| MINOR 🔴 | Naming     | Generic variable names used throughout  |

---

## SCORE BLOCK

```
─────────────────────────────────────────────────────
  CODE REVIEW SCORE
─────────────────────────────────────────────────────
  Base Score                      :   10.0
  CRITICAL          (x?)          :   −?.?
  MAJOR             (x?)          :   −?.?
  MINOR             (x?)          :   −?.?
  SUGGESTION        (x?)          :   −?.?
  CARELESS penalty  (x? findings) :   −?.?
  Consistency Bonus               :   +?.?
─────────────────────────────────────────────────────
  FINAL SCORE                     :   ?.? / 10
─────────────────────────────────────────────────────
  Verdict: EXCELLENT / GOOD / NEEDS WORK / CRITICAL ISSUES
─────────────────────────────────────────────────────
  Minimum passing score           :   8.0 / 10
─────────────────────────────────────────────────────
```

Verdicts:

- 9.0 – 10.0 → EXCELLENT
- 7.0 – 8.9 → GOOD
- 5.0 – 6.9 → NEEDS WORK
- 0.0 – 4.9 → CRITICAL ISSUES

---

## RULES

- Only review lines in the diff — ignore unchanged code
- Security findings listed first — always
- Any CRITICAL security finding called out at the very top before all other findings
- Skip dimensions with no issues — do not pad
- Output Summary Table before Score Block
- If diff is clean, say so explicitly and award full score
- Be direct — no generic advice that applies to all code

---

## PROJECT OVERRIDES — Gled Flow (Next.js 16 + Prisma 8 + Zod)

This repo is Next.js only. Apply the Next JS, React JS, TypeScript, async, error-handling,
testing and security sections; **ignore NestJS, Express and React Native sections**. Where this
section conflicts with anything above, this section wins.

### When generating code (not just reviewing)

Treat these rules as requirements. Before finishing, run the review yourself on your own diff and
fix every CRITICAL, MAJOR and CARELESS finding so the change scores at least 8.0.

Pre-submit checklist:

- [ ] No `any`, no unexplained `as`; explicit return types on exported functions
- [ ] Input validated with Zod before use (`parseBody` / `parseQuery`); list endpoints follow
      `list-pagination/SKILL.md` and enforce max page size
- [ ] Permission check on every protected route (`handleRoute(req, [Permission.X], ...)`)
- [ ] Errors thrown as `ApiError` / domain helpers; no empty `catch`; no raw DB errors to clients
- [ ] Independent awaits use `Promise.all`; no per-item query in a loop (batch it)
- [ ] Multi-step writes use a transaction; indexes exist for new filter/sort columns
- [ ] Shared constants are `as const` objects + derived `T...` union, in the domain
      `constants.ts`; tunables read from `src/lib/common/config.ts` / `.env.example`
- [ ] Money is a decimal string; no secrets or `.env` values in code
- [ ] No `console.*` (use `@/lib/logger`), no dead or commented-out code, no unused imports
- [ ] Unit tests (`*.spec.ts`) for new logic; integration test for new/changed endpoints; no
      `.only` / `.skip`
- [ ] Import order, naming and formatting match the rules above and the surrounding files

### Conflicts resolved for this repo

| Generic rule above | What this repo does |
| --- | --- |
| "Use `enum` for fixed sets" (TypeScript Standards) | Use `as const` object + derived union type, as the Shared Constants section says. Never a TS `enum` |
| Multi-tenant: every query tenant-scoped, else CRITICAL | **Does not apply.** One database per business; never add `business_id` or tenant filters |
| Next.js: "Data fetching in Server Components, never `useEffect`" | The dashboard UI is client-rendered; server state goes through TanStack Query hooks (`src/hooks`) -> axios services (`src/services`). Do not hand-copy fetched data into `useState` |
| `ConfigService` / `process.env` rules | Read env through `src/lib/common/config.ts`; document every variable in `.env.example` |
| Express/Nest "DTOs", Joi, class-validator | Zod only |
| "Unit tests colocated `*.spec.ts`" | Same, plus `*.integration.test.ts` for DB-backed endpoint tests |
| Quote style / semicolons | Match the file you edit: `src/**` uses single quotes and semicolons. Config files at the repo root use double quotes; leave them as they are |
| Prisma | Prisma 8 contract API (`db.orm`, `db.sql`), not `@prisma/client`. Use the `prisma-8` skill |
| Next.js APIs | Verify against `node_modules/next/dist/docs/` first; this version has breaking changes |

### Hard stops

- Never run tests or seeds against the dev DB; use a `*_test` database.
- Never hand-edit a merged migration.
- Never commit `.env`, secrets or real credentials.
