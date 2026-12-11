---
name: code-quality
description: Use whenever you write, edit or refactor code in this project (API routes, services, repositories, schemas, React components, hooks, tests, SQL, Prisma contract). Loads the codeReview.md rubric and project overrides so generated code passes review (score >= 8.0) the first time.
---

# Generate code that passes the code review

The project's review rubric is `.claude/skills/codeReview.md`. Generating code is not exempt
from it: write to the rubric, then review your own diff against it before you finish.

## Steps

1. **Read `.claude/skills/codeReview.md`**, especially the final "PROJECT OVERRIDES" section
   and its pre-submit checklist. The overrides beat the generic rules (e.g. `as const` objects
   instead of `enum`; no tenant scoping; Zod only; env through `src/lib/common/config.ts`).
2. **Match the nearest reference implementation** instead of inventing a new shape:
   - Route handler: `src/app/api/items/route.ts`
   - Zod schemas, service, repository, mapper: `src/lib/items/`
   - List endpoint: `.claude/skills/list-pagination/SKILL.md`
   - Integration test: `src/app/api/items/items.integration.test.ts`
3. **Check Next.js docs** in `node_modules/next/dist/docs/` before using any Next.js API.
4. **Write the code and its tests together** (`*.spec.ts` for logic, `*.integration.test.ts` for
   endpoints).
5. **Self-review.** Walk the diff in the rubric's order: security, bugs, performance, patterns,
   tests, quality, naming, formatting. Fix every CRITICAL, MAJOR and CARELESS finding.
6. **Verify:** `npx tsc --noEmit`, `npm run lint`, `npm test`; `npm run test:integration` for
   route, repository or SQL changes (only against a `*_test` database).
7. **Report** what you ran and what you could not run. If a rubric rule was deliberately
   skipped, say which and why.

## Do not

- Skip the self-review because no one asked for a review.
- Add `business_id` / tenant filters, `any`, `console.log`, hardcoded secrets or tunables.
- Copy the generic NestJS/Express/React Native advice from the rubric; it does not apply here.
