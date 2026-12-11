/**
 * Idempotent fixtures for exercising the Transaction module: payment methods, categories,
 * subcategories, items and customers. Run against a development/test database only:
 *   DATABASE_URL=... npx tsx src/prisma/seed-txn-fixtures.ts
 */
import { hashPassword } from '@/lib/auth/password';
import { CategoryKind } from '@/lib/categories/constants';

import { assertSafeFixtureDb } from './assert-safe-db';
import { db } from './db';
import { FIXTURE_PASSWORD } from './fixture-constants';

/** Known-password users for API/Postman runs (test databases only). */
async function seedUsers(): Promise<void> {
  const orm = db.orm.public;
  const accounts = [
    { email: 'txn.admin@example.test', roleName: 'Admin' },
    { email: 'txn.staff@example.test', roleName: 'Staff' },
    { email: 'txn.staff2@example.test', roleName: 'Staff' },
  ];
  for (const { email, roleName } of accounts) {
    const role = await orm.Role.where({ name: roleName }).first();
    const existing = await orm.User.where({ email }).first();
    if (role && !existing) {
      await orm.User.create({
        name: `${roleName} ${email.split('@')[0]}`,
        email,
        passwordHash: await hashPassword(FIXTURE_PASSWORD),
        roleId: role.id,
      });
    }
  }
}

async function main(): Promise<void> {
  assertSafeFixtureDb();
  await db.transaction(async tx => {
    const orm = tx.orm.public;
    const ensure = async <TRow extends { id: string }>(
      find: () => Promise<TRow | null>,
      create: () => Promise<TRow>,
    ): Promise<TRow> => (await find()) ?? (await create());

    for (const [index, name] of ['Cash', 'UPI', 'Card'].entries()) {
      await ensure(
        () => orm.PaymentMethod.where({ name }).first(),
        () => orm.PaymentMethod.create({ name, code: name.toLowerCase(), sortOrder: index }),
      );
    }
    const printing = await ensure(
      () => orm.Category.where({ name: 'Printing', kind: CategoryKind.Income }).first(),
      () => orm.Category.create({ name: 'Printing', kind: CategoryKind.Income }),
    );
    const color = await ensure(
      () => orm.Subcategory.where({ name: 'Color Printing', categoryId: printing.id }).first(),
      () => orm.Subcategory.create({ name: 'Color Printing', categoryId: printing.id }),
    );
    await ensure(
      () => orm.Category.where({ name: 'Stationery Sales', kind: CategoryKind.Income }).first(),
      () => orm.Category.create({ name: 'Stationery Sales', kind: CategoryKind.Income }),
    );
    const supplies = await ensure(
      () => orm.Category.where({ name: 'Supplies', kind: CategoryKind.Expense }).first(),
      () => orm.Category.create({ name: 'Supplies', kind: CategoryKind.Expense }),
    );
    await ensure(
      () => orm.Subcategory.where({ name: 'Paper', categoryId: supplies.id }).first(),
      () => orm.Subcategory.create({ name: 'Paper', categoryId: supplies.id }),
    );
    await ensure(
      () => orm.Item.where({ name: 'A4 Color Print' }).first(),
      () =>
        orm.Item.create({
          name: 'A4 Color Print',
          itemType: 'service',
          categoryId: printing.id,
          subcategoryId: color.id,
          defaultPrice: '15.00',
          standardCost: '6.00',
        }),
    );
    await ensure(
      () => orm.Customer.where({ phone: '9847011111' }).first(),
      () => orm.Customer.create({ name: 'Anu Joseph', phone: '9847011111' }),
    );
  });
  if (process.argv.includes('--with-users')) {
    await seedUsers();
  }
  process.exit(0);
}

void main();
