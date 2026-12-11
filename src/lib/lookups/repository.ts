import { db } from '@/prisma/db';

import { EntityStatus } from '../common/constants';

import { MAX_PAYMENT_METHOD_OPTIONS, MAX_STAFF_OPTIONS } from './constants';
import type { IPaymentMethodOption, IStaffOption } from './types';

/** Active payment methods only, in the configured order. */
export async function listActivePaymentMethods(): Promise<readonly IPaymentMethodOption[]> {
  const rows = await db.orm.public.PaymentMethod.where({ status: EntityStatus.Active })
    .orderBy([m => m.sortOrder.asc(), m => m.name.asc(), m => m.id.asc()])
    .limit(MAX_PAYMENT_METHOD_OPTIONS)
    .all();
  return rows.map(row => ({ id: row.id, name: row.name, sortOrder: row.sortOrder }));
}

/** Active users as id + name only: no contact details, credentials or role data. */
export async function listActiveStaff(): Promise<readonly IStaffOption[]> {
  const rows = await db.orm.public.User.where({ status: EntityStatus.Active })
    .orderBy([u => u.name.asc(), u => u.id.asc()])
    .limit(MAX_STAFF_OPTIONS)
    .all();
  return rows.map(row => ({ id: row.id, name: row.name }));
}
