/**
 * Deterministic fixtures for exercising DSH-01 from Postman. TEST/DEV databases only:
 *   DATABASE_URL=... npx tsx src/prisma/seed-txn-fixtures.ts --with-users   (payment methods, users)
 *   DATABASE_URL=... npx tsx src/prisma/seed-dashboard-fixtures.ts
 *
 * Creates three limited users (password: FIXTURE_PASSWORD) and a fixed 2020-03-14/15/08 data set that is
 * replaced on every run (rows are the whole of March 2020 is cleared first, so run it only on a test database).
 */
import { and } from '@prisma/orm-postgres/orm-client';

import { hashPassword } from '@/lib/auth/password';
import { FALLBACK_TIMEZONE } from '@/lib/common/constants';
import { AnalyticsPermission, DashboardPermission } from '@/lib/dashboard/constants';
import { logger } from '@/lib/logger';
import {
  TransactionPermission,
  TransactionStatus,
  TransactionType,
} from '@/lib/transactions/constants';
import { parseYmd, startOfZonedDay } from '@/lib/transactions/date-range';

import { assertSafeFixtureDb } from './assert-safe-db';
import { db } from './db';
import { FIXTURE_PASSWORD } from './fixture-constants';

const HOUR = 3600_000;
const at = (ymd: string, offsetMs = 0): Date =>
  new Date(startOfZonedDay(parseYmd(ymd), FALLBACK_TIMEZONE).getTime() + offsetMs);

const LIMITED_USERS = [
  {
    email: 'dsh.noanalytics@example.test',
    role: 'Dsh No Analytics',
    keys: [DashboardPermission.View, TransactionPermission.ViewAll],
  },
  {
    email: 'dsh.noviewall@example.test',
    role: 'Dsh No View All',
    keys: [DashboardPermission.View, AnalyticsPermission.View, TransactionPermission.ViewOwn],
  },
  {
    email: 'dsh.nodashboard@example.test',
    role: 'Dsh No Dashboard',
    keys: [AnalyticsPermission.View, TransactionPermission.ViewAll],
  },
];

async function seedLimitedUsers(): Promise<void> {
  const orm = db.orm.public;
  for (const { email, role: roleName, keys } of LIMITED_USERS) {
    let role = await orm.Role.where({ name: roleName }).first();
    if (!role) {
      role = await orm.Role.create({
        name: roleName,
        description: 'Dashboard test role',
        experience: 'operations',
      } as never);
      for (const key of keys) {
        const permission = await orm.Permission.where({ key }).first();
        if (!permission) {
          throw new Error(`permission ${key} missing; run npm run seed`);
        }
        await orm.RolePermission.create({ roleId: role.id, permissionId: permission.id });
      }
    }
    if (!(await orm.User.where({ email }).first())) {
      await orm.User.create({
        name: email.split('@')[0] as string,
        email,
        passwordHash: await hashPassword(FIXTURE_PASSWORD),
        roleId: role.id,
      });
    }
  }
}

async function seedData(): Promise<void> {
  const orm = db.orm.public;
  const user = async (email: string): Promise<string> => {
    const row = await orm.User.where({ email }).first();
    if (!row) {
      throw new Error(`${email} missing; run seed-txn-fixtures.ts --with-users`);
    }
    return row.id;
  };
  const method = async (name: string): Promise<string> => {
    const row = await orm.PaymentMethod.where({ name }).first();
    if (!row) {
      throw new Error(`payment method ${name} missing; run seed-txn-fixtures.ts`);
    }
    return row.id;
  };
  const [admin, staffA, staffB, cash, upi] = await Promise.all([
    user('txn.admin@example.test'),
    user('txn.staff@example.test'),
    user('txn.staff2@example.test'),
    method('Cash'),
    method('UPI'),
  ]);

  const old = await orm.Transaction.where(t =>
    and(t.occurredAt.gte(at('2020-03-01')), t.occurredAt.lt(at('2020-04-01'))),
  ).all();
  for (const row of old.filter(r => r.type === 'refund'))
    await orm.Transaction.where({ id: row.id }).delete();
  for (const row of old.filter(r => r.type !== 'refund'))
    await orm.Transaction.where({ id: row.id }).delete();

  let n = 0;
  const cancelled = {
    status: TransactionStatus.Cancelled,
    cancelledAt: new Date(),
    cancelledById: admin,
    cancelledReason: 'fixture',
  };
  const make = async (over: Record<string, unknown>): Promise<string> => {
    n += 1;
    const row = await orm.Transaction.create({
      referenceNo: `DSHFX-${String(n).padStart(3, '0')}`,
      status: TransactionStatus.Completed,
      quantity: '1',
      discountAmount: '0.00',
      ...over,
      unitPrice: over['total'],
      subtotal: over['total'],
    } as never);
    return row.id;
  };
  const income = (
    total: string,
    when: Date,
    by: string,
    pm = cash,
    over: object = {},
  ): Promise<string> =>
    make({
      type: TransactionType.Income,
      total,
      occurredAt: when,
      recordedById: by,
      paymentMethodId: pm,
      ...over,
    });
  const expense = (
    total: string,
    when: Date,
    by: string,
    pm = cash,
    over: object = {},
  ): Promise<string> =>
    make({
      type: TransactionType.Expense,
      total,
      occurredAt: when,
      recordedById: by,
      paymentMethodId: pm,
      payeeName: 'Vendor',
      ...over,
    });
  const refund = (
    original: string,
    total: string,
    when: Date,
    by: string,
    pm = upi,
    over: object = {},
  ): Promise<string> =>
    make({
      type: TransactionType.Refund,
      total,
      occurredAt: when,
      recordedById: by,
      paymentMethodId: pm,
      originalTransactionId: original,
      refundReason: 'fixture',
      ...over,
    });

  const DAY = '2020-03-15';
  await income('100.00', at(DAY, 9 * HOUR), admin);
  await income('50.50', at(DAY, 10 * HOUR), staffA);
  const upiIncome = await income('200.00', at(DAY, 11 * HOUR), staffA, upi);
  await income('1.00', at(DAY, 0), staffB);
  await income('2.00', at(DAY, -1), staffB);
  await income('4.00', at(DAY, 24 * HOUR), staffB);
  await income('80.00', at(DAY, 12 * HOUR), staffA, upi, cancelled);
  await expense('30.00', at(DAY, 13 * HOUR), admin);
  await expense('10.10', at(DAY, 14 * HOUR), staffB);
  await expense('99.00', at(DAY, 15 * HOUR), staffB, cash, cancelled);
  const prevUpi = await income('40.00', at('2020-03-14', 9 * HOUR), admin, upi);
  await refund(prevUpi, '25.00', at(DAY, 15 * HOUR), staffA);
  await refund(prevUpi, '5.00', at(DAY, 16 * HOUR), staffA, upi, cancelled);
  await refund(upiIncome, '10.00', at(DAY, 30 * HOUR), staffA);
  await income('60.10', at('2020-03-14', 10 * HOUR), admin);
  await expense('20.00', at('2020-03-14', 11 * HOUR), admin);
  await income('10.00', at('2020-03-08', 10 * HOUR), admin);
}

async function main(): Promise<void> {
  assertSafeFixtureDb();
  await seedLimitedUsers();
  await seedData();
  logger.info(
    'Dashboard fixtures ready (2020-03-15: sales 351.50, refunds 25.00, expenses 40.10).',
  );
  await db.close();
}

main().catch(error => {
  logger.error('Dashboard fixture seeding failed', error);
  process.exit(1);
});
