---
name: list-pagination
description: Use when adding or changing any GET list endpoint (items, transactions, customers, users, analytics tables) in this project. Defines the pagination, filtering, sorting and search conventions from spec section 15, plus the response meta shape and the reference implementation to copy.
---

# List endpoints: pagination, filtering, sorting

Code you write here must also pass `.claude/skills/codeReview.md` (see its Project overrides); use the `code-quality` skill.

Source: `GLED_FLOW_API_SPECIFICATION.md.pdf` section 15 ("One vocabulary for every list endpoint"). Follow it exactly; do not invent per-endpoint names.

## Query parameters

| Param | Type | Default | Rules |
|---|---|---|---|
| `page` | int | 1 | >= 1 (cap at 1,000,000) |
| `limit` | int | 20 | 1 to 100 (`DEFAULT_PAGE_LIMIT` / `MAX_PAGE_LIMIT` in `src/lib/transactions/constants.ts`) |
| `search` | string | none | trimmed, 2 to 100 chars, case-insensitive; the fields searched are listed per endpoint |
| `sortBy` | enum | per endpoint | whitelist per endpoint; an unknown value is invalid |
| `sortOrder` | `asc` or `desc` | per endpoint | |
| `status` | `active` / `inactive` / `all` | `active` on config entities | lifecycle statuses on transactions |
| `<entity>Id` | UUID | none | e.g. `categoryId`, `customerId`, `recordedById` |
| enum filters | enum | none | e.g. `itemType`, `type` |
| `datePreset` or `dateFrom`/`dateTo` | see spec | none | `YYYY-MM-DD`, inclusive, business timezone; the two forms cannot be combined |

Rules:
- **Offset-based pagination everywhere** (`page` and `limit`). No cursors unless the spec adds one.
- **Unknown query params are ignored** (forward compatibility). **Invalid values of known params are rejected with 400** and a `details` array (`badRequest(...)` with `zodToDetails`). Do not silently clamp, e.g. `limit=1000` is an error, not 100.
- **Bounded config collections are not paginated** and must say so in their section: categories, payment methods, roles, permissions, lookups.
- A malformed UUID in a **path** parameter is a 422 `VALIDATION_FAILED` (existing convention); in a **query** string it is a 400.

## Response shape

Use the project envelope. `data` is the array; paging info goes in `meta` next to `requestId`:

```json
{
  "success": true,
  "data": [ ... ],
  "meta": {
    "page": 1, "limit": 20, "total": 134, "totalPages": 7, "hasNextPage": true,
    "sortBy": "name", "sortOrder": "asc", "requestId": "req_..."
  }
}
```

- `totalPages = max(1, ceil(total / limit))`, `hasNextPage = page < totalPages`.
- A page past the end returns `data: []` with the real `total`, not an error.
- Applied filters may be echoed in `meta` (transactions returns `appliedFilters` and `scope`).
- Use `success(data, requestId, { meta })` from `src/lib/transactions/http.ts`.

## Implementation checklist

1. **Zod query schema** with `page`/`limit` through the `intParam(min, max)` helper (digits only, then `transform(Number)`), `.default()` values, enums for `sortBy`/`sortOrder`/`status`, and `z.uuid()` for entity ids. Parse with `schema.safeParse(Object.fromEntries(params.entries()))`; on failure `throw badRequest('One or more query parameters are invalid.', zodToDetails(error))`. Do not use `strictObject` for queries (unknown params must be ignored).
2. **Sort whitelist** maps the public `sortBy` name to a column; never interpolate user input into SQL or column names.
3. **Always add a unique tiebreaker** (`id`, in the same direction) after the sort column so pages never repeat or skip rows.
4. **Count with the same `where`** as the page query and run both in `Promise.all` (`aggregate(a => ({ total: a.count() }))`). Never load all rows to count or slice in memory.
5. **Search** uses `ilike` with `%` and `_` and `\` escaped (`escapeLike`), so user text is literal. Reject searches shorter than 2 characters instead of returning everything.
6. **Filters compose with AND** through `and(...conditions)`; an absent filter adds no condition. `status=all` adds none.
7. **Record scope** (own vs all) is derived from the caller's permissions server-side and forced into the query; never from a client param.
8. **Include related names** (category, subcategory, payment method) with `.include(rel, r => r.select(...))` in the same query to avoid N+1.
9. **Money** in rows is a two-decimal string via `formatMoney`; never a JS number.
10. **Indexes:** make sure the filter + sort columns are indexed (e.g. `(status, category_id)`, `(occurred_at)`); add one in the contract if a new combination is hot.
11. **Large raw-SQL lists** (e.g. customers with stats) apply `LIMIT`/`OFFSET` after joining stats so paging cannot change the totals.

## Reference implementations (copy these)

- Simple catalog list: `src/lib/items/schemas.ts` (`itemListQuerySchema`, `parseItemListQuery`), `src/lib/items/repository.ts` (`listItemsPage`), `src/lib/items/item.service.ts` (`listItems`), route `src/app/api/items/route.ts`.
- Rich list with date ranges, scope and csv filters: `src/lib/transactions/schemas.ts`, `filters.ts`, `repository.ts` (`listPage`), `transaction.service.ts` (`listTransactions`).
- Raw SQL list with computed stats: `src/lib/customers/stats.repository.ts`.

## Tests to write for every list endpoint

- defaults (page 1, limit 20, default `status`), custom `page`/`limit`, `total`/`totalPages`/`hasNextPage`, a page beyond the end;
- each filter alone and combined; `status=all`;
- search match, case-insensitivity, literal `%`, too-short search rejected;
- every `sortBy` in both directions, and stable order with equal sort values;
- 400 for invalid `limit` (0, 101), `page` (0), enums, UUIDs; unknown params still 200;
- 401 without a token and 403 without the view permission; own-scope users never see others' rows.

Items covers most of this in `src/app/api/items/items.integration.test.ts` (list block).
