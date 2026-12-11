-- AUD-01 database verification. Run against the TEST database: psql -d gled_flow_txn_test -f <this file>
-- Variables for the last queries: -v txn=<transaction uuid> -v actor=<user uuid>

-- 1. Table structure
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'audit_logs'
ORDER BY ordinal_position;

-- 2. Foreign keys (expected: user_id -> users(id) ON DELETE SET NULL)
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint WHERE conrelid = 'public.audit_logs'::regclass AND contype = 'f';

-- 3. Indexes
SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'audit_logs' ORDER BY indexname;

-- 4. Counts: overall and by stored action / entity type
SELECT count(*) AS total FROM audit_logs;
SELECT entity_type, action, count(*) FROM audit_logs GROUP BY 1, 2 ORDER BY 3 DESC;

-- 5. Recent records with their actor (the join AUD-01 performs)
SELECT a.id, a.created_at, a.action, a.entity_type, a.entity_id, a.entity_label,
       u.id AS actor_id, u.name AS actor_name
FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
ORDER BY a.created_at DESC, a.id DESC LIMIT 20;

-- 6. Financial edits: old and new value per changed field (changes = {field: {old, new}})
SELECT a.created_at, a.entity_label, c.key AS field, c.value ->> 'old' AS old_value, c.value ->> 'new' AS new_value,
       a.reason, u.name AS editor
FROM audit_logs a
CROSS JOIN LATERAL jsonb_each(a.changes) AS c
LEFT JOIN users u ON u.id = a.user_id
WHERE a.action = 'transaction.updated' AND a.entity_id = :'txn'
ORDER BY a.created_at, a.id;

-- 7. Integrity: every financial mutation has an audit row. Edits bump transactions.version, so a
--    transaction at version N should have at least N-1 'transaction.updated' rows (exceptions = bug).
SELECT t.id, t.reference_no, t.version,
       (SELECT count(*) FROM audit_logs a WHERE a.entity_id = t.id AND a.action = 'transaction.updated') AS audited_edits
FROM transactions t
WHERE t.type <> 'refund'
  AND (SELECT count(*) FROM audit_logs a WHERE a.entity_id = t.id AND a.action = 'transaction.updated') < t.version - 1
LIMIT 50;

-- 8. Actor relationship: rows whose actor no longer exists (user deleted -> user_id set NULL) vs system rows
SELECT count(*) FILTER (WHERE user_id IS NULL) AS without_actor, count(*) FILTER (WHERE user_id IS NOT NULL) AS with_actor FROM audit_logs;

-- 9. Secrets must never sit in changes/metadata (expect 0 rows; AUD-01 also redacts defensively)
SELECT id, action FROM audit_logs
WHERE (changes::text ~* '(password|token|secret)' OR metadata::text ~* '(password|token|secret)') LIMIT 20;

-- 10. Query plan of the default list and of a filtered list (look for Index Scan, not Seq Scan)
EXPLAIN SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 20;
EXPLAIN SELECT * FROM audit_logs WHERE user_id = :'actor' ORDER BY created_at DESC, id DESC LIMIT 20;
