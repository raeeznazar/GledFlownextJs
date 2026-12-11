-- SRC-01 global search: index inventory and planner checks.
-- Run against a *_test database only:
--   psql -d gled_flow_txn_test -f src/prisma/sql/search-verification.sql
--
-- On a small table the planner rightly prefers a sequential scan, so each probe below turns
-- seq scans off for the transaction to prove the index CAN serve the predicate. Expect an
-- "Index Scan" / "Bitmap Index Scan on idx_..." node per probe. Use selective terms: a term
-- that matches most rows (e.g. 'INC-2026') is correctly answered without the trigram index.

-- 1. pg_trgm and every search index exist (expect 10 rows: 9 trigram + the total B-tree).
SELECT extname FROM pg_extension WHERE extname = 'pg_trgm';
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND (indexname LIKE 'idx\_%\_trgm' OR indexname = 'idx_transactions_total')
ORDER BY tablename, indexname;

BEGIN;
SET LOCAL enable_seqscan = off;

-- 2. Transactions: reference number substring (idx_transactions_reference_no_trgm).
EXPLAIN SELECT id, reference_no, type, total, occurred_at FROM transactions
WHERE reference_no ILIKE '%000142%' ORDER BY occurred_at DESC, id DESC LIMIT 5;

-- 3. Transactions: exact amount (idx_transactions_total).
EXPLAIN SELECT id FROM transactions WHERE total = 450.00 LIMIT 5;

-- 4. Customers: each searched column on its own (idx_customers_name/email/phone_trgm). The
--    API ORs them; at this table size the planner may prefer the status index for the combined
--    predicate, but each column's trigram index is usable and wins as the table grows.
EXPLAIN SELECT id FROM customers WHERE name ILIKE '%anu%';
EXPLAIN SELECT id FROM customers WHERE email ILIKE '%anu%';
EXPLAIN SELECT id FROM customers WHERE phone ILIKE '%98765%';

-- 5. Items: name substring (idx_items_name_trgm).
EXPLAIN SELECT id, name, item_type, default_price FROM items
WHERE status = 'active' AND name ILIKE '%pen%' ORDER BY name, id LIMIT 5;

-- 6. Users: name / username / email / phone substring (idx_users_*_trgm).
EXPLAIN SELECT id, name, username, email, phone FROM users
WHERE name ILIKE '%anu%' OR username ILIKE '%anu%' OR email ILIKE '%anu%' OR phone ILIKE '%98765%'
ORDER BY name, id LIMIT 5;
ROLLBACK;

-- 7. Wildcards in user input are matched literally (the API escapes % _ \ before binding).
SELECT count(*) AS literal_percent_matches FROM customers WHERE name ILIKE '%\%%' ESCAPE '\';

-- 8. Own-scope check: a recorder only ever matches their own rows (replace the uuid).
-- SELECT count(*) FROM transactions
-- WHERE reference_no ILIKE '%INC%' AND recorded_by = '00000000-0000-0000-0000-000000000000';
