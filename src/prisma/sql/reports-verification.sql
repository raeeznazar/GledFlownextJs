-- Independent cross-check of RPT-01 headline figures (does not reuse the application queries).
-- Usage: psql -d <test db> -v from=2018-06-01 -v to=2018-06-30 -v tz=Asia/Kolkata -f src/prisma/sql/reports-verification.sql
-- Compare with: GET /api/v1/reports/{revenue|expense|profitability}?dateFrom=<from>&dateTo=<to>
\set ON_ERROR_STOP on
WITH w AS (
  SELECT (:'from'::date::timestamp AT TIME ZONE :'tz') AS d_from,
         ((:'to'::date + 1)::timestamp AT TIME ZONE :'tz') AS d_to
), q AS (
  SELECT t.* FROM transactions t, w
  WHERE t.status NOT IN ('cancelled', 'draft')
    AND t.occurred_at >= w.d_from AND t.occurred_at < w.d_to
)
SELECT 'headline' AS section,
       coalesce(sum(total) FILTER (WHERE type = 'income'), 0)::numeric(14,2)  AS gross_revenue,
       coalesce(sum(total) FILTER (WHERE type = 'refund'), 0)::numeric(14,2)  AS refunds,
       (coalesce(sum(total) FILTER (WHERE type = 'income'), 0)
        - coalesce(sum(total) FILTER (WHERE type = 'refund'), 0))::numeric(14,2) AS net_revenue,
       coalesce(sum(total) FILTER (WHERE type = 'expense'), 0)::numeric(14,2) AS expenses,
       (coalesce(sum(total) FILTER (WHERE type = 'income'), 0)
        - coalesce(sum(total) FILTER (WHERE type = 'refund'), 0)
        - coalesce(sum(total) FILTER (WHERE type = 'expense'), 0))::numeric(14,2) AS profit
FROM q;

-- Revenue / refunds by category. A refund takes the category of its ORIGINAL income, and is dated
-- by its own occurred_at (the window above), so it can land in a different period than the sale.
WITH w AS (
  SELECT (:'from'::date::timestamp AT TIME ZONE :'tz') AS d_from,
         ((:'to'::date + 1)::timestamp AT TIME ZONE :'tz') AS d_to
)
SELECT 'by_category' AS section,
       coalesce(c.name, 'Uncategorised') AS category,
       sum(t.total) FILTER (WHERE t.type = 'income')::numeric(14,2) AS income,
       sum(t.total) FILTER (WHERE t.type = 'refund')::numeric(14,2) AS refunded
FROM transactions t
LEFT JOIN transactions o ON o.id = t.original_transaction_id
LEFT JOIN categories c ON c.id = CASE WHEN t.type = 'refund' THEN o.category_id ELSE t.category_id END,
     w
WHERE t.type IN ('income', 'refund') AND t.status NOT IN ('cancelled', 'draft')
  AND t.occurred_at >= w.d_from AND t.occurred_at < w.d_to
GROUP BY 2 ORDER BY 3 DESC NULLS LAST;

-- Largest expenses (expense report, "largestExpenses" section).
WITH w AS (
  SELECT (:'from'::date::timestamp AT TIME ZONE :'tz') AS d_from,
         ((:'to'::date + 1)::timestamp AT TIME ZONE :'tz') AS d_to
)
SELECT to_char(t.occurred_at AT TIME ZONE :'tz', 'YYYY-MM-DD') AS occurred_on, c.name AS category, t.payee_name, t.total
FROM transactions t LEFT JOIN categories c ON c.id = t.category_id, w
WHERE t.type = 'expense' AND t.status NOT IN ('cancelled', 'draft')
  AND t.occurred_at >= w.d_from AND t.occurred_at < w.d_to
ORDER BY t.total DESC, t.occurred_at, t.id LIMIT 10;
