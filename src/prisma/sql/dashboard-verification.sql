-- Independent cross-check of DSH-01 (does not reuse the application query).
-- Usage: psql -d <db> -v day=2020-03-15 -v tz=Asia/Kolkata -f src/prisma/sql/dashboard-verification.sql
\set ON_ERROR_STOP on
WITH w AS (
  SELECT (:'day'::date::timestamp AT TIME ZONE :'tz')                       AS d_from,
         ((:'day'::date + 1)::timestamp AT TIME ZONE :'tz')                 AS d_to,
         ((:'day'::date - 1)::timestamp AT TIME ZONE :'tz')                 AS p_from
), q AS (
  SELECT t.*, (t.occurred_at >= w.d_from AND t.occurred_at < w.d_to) AS cur,
              (t.occurred_at >= w.p_from AND t.occurred_at < w.d_from) AS prev
  FROM transactions t, w
  WHERE t.status NOT IN ('cancelled','draft')
)
SELECT 'activity' AS section,
       count(*) FILTER (WHERE cur)                       AS transaction_count,
       count(*) FILTER (WHERE cur AND type='income')     AS income_count,
       count(*) FILTER (WHERE cur AND type='expense')    AS expense_count,
       count(*) FILTER (WHERE cur AND type='refund')     AS refund_count
FROM q;

WITH w AS (
  SELECT (:'day'::date::timestamp AT TIME ZONE :'tz') AS d_from,
         ((:'day'::date + 1)::timestamp AT TIME ZONE :'tz') AS d_to,
         ((:'day'::date - 1)::timestamp AT TIME ZONE :'tz') AS p_from
), q AS (
  SELECT t.*, (t.occurred_at >= w.d_from AND t.occurred_at < w.d_to) AS cur,
              (t.occurred_at >= w.p_from AND t.occurred_at < w.d_from) AS prev
  FROM transactions t, w WHERE t.status NOT IN ('cancelled','draft')
)
SELECT 'financials' AS section,
       coalesce(sum(total) FILTER (WHERE cur AND type='income'),0)  AS sales,
       coalesce(sum(total) FILTER (WHERE cur AND type='refund'),0)  AS refunds,
       coalesce(sum(total) FILTER (WHERE cur AND type='income'),0)
         - coalesce(sum(total) FILTER (WHERE cur AND type='refund'),0) AS net_revenue,
       coalesce(sum(total) FILTER (WHERE cur AND type='expense'),0) AS expenses,
       coalesce(sum(total) FILTER (WHERE cur AND type='income'),0)
         - coalesce(sum(total) FILTER (WHERE cur AND type='refund'),0)
         - coalesce(sum(total) FILTER (WHERE cur AND type='expense'),0) AS estimated_profit,
       coalesce(sum(total) FILTER (WHERE prev AND type='income'),0) AS prev_sales
FROM q;

WITH w AS (
  SELECT (:'day'::date::timestamp AT TIME ZONE :'tz') AS d_from,
         ((:'day'::date + 1)::timestamp AT TIME ZONE :'tz') AS d_to
)
SELECT 'collection' AS section, pm.name,
       sum(CASE t.type WHEN 'income' THEN t.total WHEN 'refund' THEN -t.total END) AS amount
FROM transactions t JOIN payment_methods pm ON pm.id = t.payment_method_id, w
WHERE t.status NOT IN ('cancelled','draft') AND t.type IN ('income','refund')
  AND t.occurred_at >= w.d_from AND t.occurred_at < w.d_to
GROUP BY pm.name ORDER BY amount DESC;

-- Invariant: no qualifying refund exceeds its original sale in total.
SELECT 'refund_over_original' AS check, count(*) AS violations
FROM (SELECT o.id FROM transactions o JOIN transactions r ON r.original_transaction_id = o.id
      WHERE r.status <> 'cancelled' GROUP BY o.id, o.total HAVING sum(r.total) > o.total) bad;
