-- Transaction module: read-only verification queries.   psql "$DATABASE_URL" -f this-file

\echo '1. All transaction records (latest 50)'
SELECT reference_no, type, status, occurred_at, total, refunded_amount, recorded_by, version
FROM transactions ORDER BY created_at DESC LIMIT 50;

\echo '2. Income totals (non-cancelled)'
SELECT count(*) AS n, COALESCE(sum(total), 0) AS income_total
FROM transactions WHERE type = 'income' AND status <> 'cancelled';

\echo '3. Expense totals (non-cancelled)'
SELECT count(*) AS n, COALESCE(sum(total), 0) AS expense_total
FROM transactions WHERE type = 'expense' AND status <> 'cancelled';

\echo '4. Refund totals (non-cancelled)'
SELECT count(*) AS n, COALESCE(sum(total), 0) AS refund_total
FROM transactions WHERE type = 'refund' AND status <> 'cancelled';

\echo '5/6. refunded_amount and refundable amount per income; MISMATCH must be false everywhere'
SELECT i.reference_no, i.status, i.total, i.refunded_amount,
       i.total - i.refunded_amount AS refundable_amount,
       COALESCE(r.active_refunds, 0) AS recomputed_refunded,
       (i.refunded_amount <> COALESCE(r.active_refunds, 0)) AS mismatch
FROM transactions i
LEFT JOIN (SELECT original_transaction_id, sum(total) AS active_refunds
           FROM transactions WHERE type = 'refund' AND status <> 'cancelled'
           GROUP BY original_transaction_id) r ON r.original_transaction_id = i.id
WHERE i.type = 'income'
ORDER BY mismatch DESC, i.created_at DESC LIMIT 50;

\echo '7. Transaction statuses'
SELECT type, status, count(*) FROM transactions GROUP BY 1, 2 ORDER BY 1, 2;

\echo '7b. Income status must agree with refunded_amount (expect 0 rows)'
SELECT reference_no, status, total, refunded_amount FROM transactions
WHERE type = 'income' AND status <> 'cancelled' AND status <>
  CASE WHEN refunded_amount = 0 THEN 'completed'
       WHEN refunded_amount < total THEN 'partially_refunded' ELSE 'refunded' END;

\echo '8. Reference counters vs highest issued reference'
SELECT c.type, c.year, c.last_value,
       (SELECT max(split_part(reference_no, '-', 3)::int) FROM transactions t
        WHERE t.type = c.type AND split_part(t.reference_no, '-', 2)::int = c.year) AS max_issued
FROM reference_counters c ORDER BY 1, 2;

\echo '9. Duplicate reference numbers (expect 0 rows)'
SELECT reference_no, count(*) FROM transactions GROUP BY 1 HAVING count(*) > 1;

\echo '10. Transactions with invalid references (expect 0 rows)'
SELECT reference_no FROM transactions
WHERE reference_no !~ '^(INC|EXP|RFD)-[0-9]{4}-[0-9]{6,}$'
   OR (type = 'income'  AND reference_no NOT LIKE 'INC-%')
   OR (type = 'expense' AND reference_no NOT LIKE 'EXP-%')
   OR (type = 'refund'  AND reference_no NOT LIKE 'RFD-%');

\echo '11. Orphaned foreign keys (expect 0 in every column)'
SELECT 'category'  AS fk, count(*) FROM transactions t LEFT JOIN categories c ON c.id = t.category_id WHERE t.category_id IS NOT NULL AND c.id IS NULL
UNION ALL SELECT 'subcategory', count(*) FROM transactions t LEFT JOIN subcategories s ON s.id = t.subcategory_id WHERE t.subcategory_id IS NOT NULL AND s.id IS NULL
UNION ALL SELECT 'item', count(*) FROM transactions t LEFT JOIN items i ON i.id = t.item_id WHERE t.item_id IS NOT NULL AND i.id IS NULL
UNION ALL SELECT 'customer', count(*) FROM transactions t LEFT JOIN customers c ON c.id = t.customer_id WHERE t.customer_id IS NOT NULL AND c.id IS NULL
UNION ALL SELECT 'payment_method', count(*) FROM transactions t LEFT JOIN payment_methods p ON p.id = t.payment_method_id WHERE p.id IS NULL
UNION ALL SELECT 'recorded_by', count(*) FROM transactions t LEFT JOIN users u ON u.id = t.recorded_by WHERE u.id IS NULL
UNION ALL SELECT 'original_transaction', count(*) FROM transactions t LEFT JOIN transactions o ON o.id = t.original_transaction_id WHERE t.original_transaction_id IS NOT NULL AND o.id IS NULL
UNION ALL SELECT 'refund_original_not_income', count(*) FROM transactions t JOIN transactions o ON o.id = t.original_transaction_id WHERE o.type <> 'income';

\echo '11b. Active refunds must never exceed the original total (expect 0 rows)'
SELECT i.reference_no, i.total, sum(r.total) AS refunded
FROM transactions i JOIN transactions r ON r.original_transaction_id = i.id AND r.status <> 'cancelled'
GROUP BY i.id HAVING sum(r.total) > i.total;

\echo '12. Audit records for transaction changes'
SELECT action, count(*) FROM audit_logs WHERE entity_type = 'transaction' GROUP BY 1 ORDER BY 1;
SELECT a.created_at, a.action, a.entity_label, a.reason, a.changes, a.request_id, u.name AS actor
FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
WHERE a.entity_type = 'transaction' ORDER BY a.created_at DESC LIMIT 25;

\echo '13. Idempotency records'
SELECT endpoint, response_status, expires_at, expires_at < now() AS expired, created_at
FROM idempotency_keys ORDER BY created_at DESC LIMIT 25;
SELECT count(*) AS expired_pending_purge FROM idempotency_keys WHERE expires_at < now();

\echo '14. Transactions recorded by each user'
SELECT u.name, t.type, count(*) AS n, sum(t.total) AS total
FROM transactions t JOIN users u ON u.id = t.recorded_by
WHERE t.status <> 'cancelled' GROUP BY u.name, t.type ORDER BY u.name, t.type;
