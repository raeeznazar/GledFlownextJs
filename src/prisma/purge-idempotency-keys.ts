/**
 * Deletes expired idempotency keys (retention is IDEMPOTENCY_KEY_TTL_HOURS, default 7 days). Safe to run repeatedly, e.g. from cron:
 *   npm run idempotency:purge
 */
import { logger } from '@/lib/logger';
import { purgeExpiredKeys } from '@/lib/transactions/idempotency.service';

import { db } from './db';

async function main(): Promise<void> {
  const before = await db.orm.public.IdempotencyKey.aggregate(a => ({ n: a.count() }));
  await purgeExpiredKeys(db);
  const after = await db.orm.public.IdempotencyKey.aggregate(a => ({ n: a.count() }));
  logger.info('Idempotency keys purged', { removed: before.n - after.n, remaining: after.n });
  process.exit(0);
}

void main();
