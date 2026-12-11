-- Section 12 verification (read-only). Run against a *_test database or a copy.

-- 1. business_settings is a singleton (expect exactly 1 row, singleton = true).
SELECT count(*) AS rows, bool_and(singleton) AS all_singleton FROM business_settings;

-- 2. Every payment method has a well-formed, unique code (expect 0 rows from each).
SELECT id, code FROM payment_methods WHERE code !~ '^[a-z0-9_]{2,50}$';
SELECT code, count(*) FROM payment_methods GROUP BY code HAVING count(*) > 1;
SELECT lower(name), count(*) FROM payment_methods GROUP BY lower(name) HAVING count(*) > 1;

-- 3. usageCount per method as the API reports it (all statuses except draft).
SELECT pm.id, pm.code, pm.status,
       count(t.id) FILTER (WHERE t.status <> 'draft') AS usage_count
FROM payment_methods pm
LEFT JOIN transactions t ON t.payment_method_id = pm.id
GROUP BY pm.id, pm.code, pm.status
ORDER BY pm.sort_order, pm.name;

-- 4. Referential integrity: no transaction or closing snapshot points at a missing method (expect 0).
SELECT count(*) AS orphan_transactions FROM transactions t
  LEFT JOIN payment_methods pm ON pm.id = t.payment_method_id WHERE pm.id IS NULL;
SELECT count(*) AS orphan_snapshots FROM day_closing_payment_method_totals d
  LEFT JOIN payment_methods pm ON pm.id = d.payment_method_id WHERE pm.id IS NULL;

-- 5. Inactive methods still referenced by history (they must remain; informational).
SELECT pm.code, count(t.id) AS transactions FROM payment_methods pm
  JOIN transactions t ON t.payment_method_id = pm.id WHERE pm.status = 'inactive' GROUP BY pm.code;

-- 6. Audit trail of the module.
SELECT action, count(*) FROM audit_logs
 WHERE action LIKE 'payment_method.%' OR action LIKE 'business.%' GROUP BY action ORDER BY action;
