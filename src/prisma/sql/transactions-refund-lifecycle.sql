-- Refund lifecycle check. Runs entirely inside a transaction that is ROLLED BACK, so no real
-- records are touched.  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f this-file
-- Needs at least one user, one income category and one payment method to exist.
BEGIN;

CREATE TEMP TABLE lifecycle_ctx AS
SELECT (SELECT id FROM users ORDER BY created_at LIMIT 1) AS user_id,
       (SELECT id FROM categories WHERE kind = 'income' ORDER BY created_at LIMIT 1) AS category_id,
       (SELECT id FROM payment_methods ORDER BY created_at LIMIT 1) AS pm_id;

-- Same status rule the service applies.
CREATE FUNCTION pg_temp.expect(label text, ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT ok THEN RAISE EXCEPTION 'LIFECYCLE CHECK FAILED: %', label; END IF;
  RAISE NOTICE 'ok  - %', label;
END $$;

CREATE FUNCTION pg_temp.recompute(original uuid) RETURNS void LANGUAGE sql AS $$
  UPDATE transactions o SET
    refunded_amount = COALESCE((SELECT sum(total) FROM transactions r
                                WHERE r.original_transaction_id = o.id AND r.status <> 'cancelled'), 0),
    status = CASE
      WHEN COALESCE((SELECT sum(total) FROM transactions r WHERE r.original_transaction_id = o.id AND r.status <> 'cancelled'), 0) = 0 THEN 'completed'
      WHEN COALESCE((SELECT sum(total) FROM transactions r WHERE r.original_transaction_id = o.id AND r.status <> 'cancelled'), 0) < o.total THEN 'partially_refunded'
      ELSE 'refunded' END
  WHERE o.id = original
$$;

-- 1. income of 450.00
INSERT INTO transactions (id, reference_no, type, status, occurred_at, category_id, quantity, unit_price, subtotal,
                          discount_amount, total, payment_method_id, recorded_by, updated_at)
SELECT '00000000-0000-7000-8000-0000000000a1', 'INC-9999-000001', 'income', 'completed', now() - interval '1 hour',
       category_id, 30, 15.00, 450.00, 0, 450.00, pm_id, user_id, now() FROM lifecycle_ctx;

-- 2. partial refund 150, 3. another partial refund 100
INSERT INTO transactions (id, reference_no, type, status, occurred_at, quantity, unit_price, subtotal, discount_amount,
                          total, payment_method_id, original_transaction_id, refund_reason, recorded_by, updated_at)
SELECT '00000000-0000-7000-8000-0000000000b1', 'RFD-9999-000001', 'refund', 'completed', now(), 1, 150, 150, 0, 150,
       pm_id, '00000000-0000-7000-8000-0000000000a1', 'smudged', user_id, now() FROM lifecycle_ctx;
SELECT pg_temp.recompute('00000000-0000-7000-8000-0000000000a1');
SELECT pg_temp.expect('partially_refunded after first refund',
  (SELECT status = 'partially_refunded' AND refunded_amount = 150 AND total - refunded_amount = 300
   FROM transactions WHERE id = '00000000-0000-7000-8000-0000000000a1'));

INSERT INTO transactions (id, reference_no, type, status, occurred_at, quantity, unit_price, subtotal, discount_amount,
                          total, payment_method_id, original_transaction_id, refund_reason, recorded_by, updated_at)
SELECT '00000000-0000-7000-8000-0000000000b2', 'RFD-9999-000002', 'refund', 'completed', now(), 1, 100, 100, 0, 100,
       pm_id, '00000000-0000-7000-8000-0000000000a1', 'wrong size', user_id, now() FROM lifecycle_ctx;
SELECT pg_temp.recompute('00000000-0000-7000-8000-0000000000a1');
SELECT pg_temp.expect('still partially_refunded, refundable 200',
  (SELECT status = 'partially_refunded' AND refunded_amount = 250 AND total - refunded_amount = 200
   FROM transactions WHERE id = '00000000-0000-7000-8000-0000000000a1'));

-- 4. reach the full refund
INSERT INTO transactions (id, reference_no, type, status, occurred_at, quantity, unit_price, subtotal, discount_amount,
                          total, payment_method_id, original_transaction_id, refund_reason, recorded_by, updated_at)
SELECT '00000000-0000-7000-8000-0000000000b3', 'RFD-9999-000003', 'refund', 'completed', now(), 1, 200, 200, 0, 200,
       pm_id, '00000000-0000-7000-8000-0000000000a1', 'cancelled order', user_id, now() FROM lifecycle_ctx;
SELECT pg_temp.recompute('00000000-0000-7000-8000-0000000000a1');
SELECT pg_temp.expect('refunded when refunds reach the total',
  (SELECT status = 'refunded' AND refunded_amount = 450 AND total - refunded_amount = 0
   FROM transactions WHERE id = '00000000-0000-7000-8000-0000000000a1'));

-- 5. over-refund is blocked by the CHECK (refunded_amount <= total)
SAVEPOINT over_refund;
DO $$ BEGIN
  UPDATE transactions SET refunded_amount = 450.01 WHERE id = '00000000-0000-7000-8000-0000000000a1';
  RAISE EXCEPTION 'LIFECYCLE CHECK FAILED: over-refund was accepted';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok  - over-refund rejected by transactions_refunded_in_range';
END $$;
ROLLBACK TO SAVEPOINT over_refund;

-- 6. cancel one refund (the 200 one) and re-derive the original
UPDATE transactions SET status = 'cancelled', cancelled_at = now(), cancelled_reason = 'test'
WHERE id = '00000000-0000-7000-8000-0000000000b3';
SELECT pg_temp.recompute('00000000-0000-7000-8000-0000000000a1');
SELECT pg_temp.expect('after cancelling a refund: partially_refunded, refundable 200 again',
  (SELECT status = 'partially_refunded' AND refunded_amount = 250 AND total - refunded_amount = 200
   FROM transactions WHERE id = '00000000-0000-7000-8000-0000000000a1'));

-- 7. structural constraints
SAVEPOINT bad_refund;
DO $$ BEGIN
  INSERT INTO transactions (id, reference_no, type, status, occurred_at, quantity, unit_price, subtotal, discount_amount,
                            total, payment_method_id, refund_reason, recorded_by, updated_at)
  SELECT gen_random_uuid(), 'RFD-9999-000099', 'refund', 'completed', now(), 1, 1, 1, 0, 1, pm_id, 'x', user_id, now()
  FROM lifecycle_ctx;
  RAISE EXCEPTION 'LIFECYCLE CHECK FAILED: refund without original accepted';
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok  - refund without original_transaction_id rejected';
END $$;
ROLLBACK TO SAVEPOINT bad_refund;

SAVEPOINT bad_delete;
DO $$ BEGIN
  DELETE FROM categories WHERE id = (SELECT category_id FROM lifecycle_ctx);
  RAISE EXCEPTION 'LIFECYCLE CHECK FAILED: referenced category deleted';
EXCEPTION WHEN restrict_violation OR foreign_key_violation THEN RAISE NOTICE 'ok  - referenced master record cannot be deleted (RESTRICT)';
END $$;
ROLLBACK TO SAVEPOINT bad_delete;

ROLLBACK;
\echo 'Lifecycle test finished; everything was rolled back.'
