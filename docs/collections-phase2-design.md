# Collections — Phase 1 rules and Phase 2 design (design only, NOT implemented)

Source: `GLED_FLOW_API_SPECIFICATION.md` §10 (draft v0.1). Fields marked *proposed* are a starting
design, not defined by the specification.

## Phase 1 (implemented)

Collections are not a module or table. They are derived from `transactions`:

    collection(payment method, range) =
        SUM(total) of income  - SUM(total) of refund
        where status NOT IN ('cancelled','draft'), dated by each row's own occurred_at

- Business-timezone day boundaries (`business_settings.timezone`), converted to UTC for filtering.
- One shared calculation: `src/lib/analytics/collection.ts` reuses the ANL-03 SQL
  (`type=income|refund`, `dimension=paymentMethod`). DSH-01 `financials.collection` and
  `GET /analytics/breakdown` therefore cannot disagree.
- **Refund payment-method rule (from the schema, not assumed):** every refund row has its own
  NOT NULL `payment_method_id`, chosen in the refund form, and it may differ from the original
  sale. A refund is counted under the method it was **paid back through**. It is not attributed to
  the original's method. (Category and item *are* inherited from the original in analytics.)
- Phase 1 assumes every sale is paid in full, so collection total = net revenue.
- A method refunded more than it collected in a window shows a negative amount (cash handed out).
- Read paths: `GET /dashboard/summary` (DSH-01), `GET /analytics/breakdown` (ANL-03),
  `GET /transactions?type=income,refund&paymentMethodId=…&status=completed,partially_refunded,refunded` (TXN-01).
  Permissions are the existing ones (`dashboard:view`; `analytics:view` + `transaction:view_all`
  for financials; `analytics:view`; `transaction:view_*`). No `collection:*` permission exists.

## Phase 2 (design only)

### 2.1 Payment status on income
`payment_status`: `paid | partially_paid | credit` on income transactions (default `paid`, so
Phase 1 rows stay valid and need no backfill beyond the default).
Sale amount (`total`) and money received diverge:

    collection(method, range) = SUM(payments.amount by paid_at in range) - refunds paid out
    outstanding(sale)         = total - SUM(payments.amount) - refunded_amount_not_yet_paid_back?

Open point: a refund on an unpaid/partly-paid sale may reduce the *receivable* rather than pay cash
out. Rule needed so a refund is never both subtracted from collection and from outstanding
(see unresolved decisions).

### 2.2 `payments` table (*proposed*)
| column | type | note |
|---|---|---|
| id | uuid pk | uuidv7 like other tables |
| transaction_id | uuid fk → transactions(id) ON DELETE RESTRICT | income only (check via trigger/service) |
| amount | numeric(14,2) | > 0 |
| payment_method_id | uuid fk → payment_methods(id) | |
| paid_at | timestamptz | actual receipt time (used for collection) |
| reference | varchar, null | UPI/bank reference |
| notes | text, null | |
| recorded_by | uuid fk → users(id) | |
| created_at | timestamptz | |

Indexes: `(transaction_id)`, `(paid_at)`, `(payment_method_id, paid_at)`.
Constraint: SUM(payments) per sale must not exceed `total` (enforced under a row lock on the sale,
as refunds already do). No `business_id` (one DB per business).
Migration: existing `paid` income gets one synthetic payment per sale **only if** the owner approves
(`paid_at = occurred_at`, same method); otherwise Phase 1 rows keep being read through the Phase 1
formula. Never backfill silently.

Endpoints: `TXN-09 GET /transactions/:transactionId/payments`,
`TXN-10 POST /transactions/:transactionId/payments` (Idempotency-Key, like TXN-02/06).
Cancelling a sale with payments follows the existing cancel rules (blocked by active refunds);
decide what happens to its payments.

### 2.3 `day_closings` table (*proposed*)
`id uuid pk`, `closing_date date unique` (business-local), `expected_cash`, `actual_cash`,
`expected_upi`, `expected_bank`, `variance` (= actual_cash − expected_cash), `variance_reason text null`,
`closed_by uuid`, `closed_at timestamptz`, `created_at`, `updated_at`; all money `numeric(14,2)`.
Expected amounts are computed from the collection formula for that business day, per method.
Endpoints: `DAY-01 GET /day-closings`, `DAY-02 GET /day-closings/:date` (preview for an open day,
record when closed), `DAY-03 POST /day-closings`. New permission(s) to be defined by the spec.

### 2.4 Unresolved business decisions
1. Can a closed day be reopened, by whom, and is it audited?
2. Can a day be closed more than once (re-close after reopen)?
3. Late transactions: a sale/refund recorded after close but dated inside the closed day —
   blocked, allowed with an adjustment, or rolled into the next day?
4. Backdated transactions for an already-closed date (spec allows backdating, D-10).
5. Are UPI and bank totals physically reconciled, or only cash counted?
6. Refund on a credit/partially-paid sale: reduces receivable or pays out cash?
7. Is `partially_paid` allowed to be refunded beyond the amount received?
8. Does cancelling a sale cancel/void its payments?
9. Should the Phase 1 "refund counted under the method paid back through" rule continue in Phase 2?
