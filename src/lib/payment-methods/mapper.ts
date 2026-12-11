import { EntityStatus } from '../common/constants';

interface IPaymentMethodRow {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly description: string | null;
  readonly sortOrder: number;
  readonly status: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface IPaymentMethodDto {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly description: string | null;
  readonly sortOrder: number;
  readonly isActive: boolean;
  readonly usageCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** One shape for list, create and update (a superset of each endpoint's documented fields). */
export const toPaymentMethodDto = (
  row: IPaymentMethodRow,
  usageCount: number,
): IPaymentMethodDto => ({
  id: row.id,
  name: row.name,
  code: row.code,
  description: row.description,
  sortOrder: row.sortOrder,
  isActive: row.status === EntityStatus.Active,
  usageCount,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
