import { EntityStatus } from '../common/constants';
import type { TOrmHost } from '../common/db-helpers';
import { ApiError, validationFailed, type IFieldError } from '../common/errors';
import { DetailCode } from '../common/validation';

import { ErrorCode } from './constants';

export interface IReferenceInput {
  /** Null only for an expense, whose category is optional. */
  readonly categoryId: string | null;
  readonly subcategoryId: string | null;
  readonly itemId: string | null;
  readonly customerId: string | null;
  readonly paymentMethodId: string;
}

/** Which references changed; only those must be active (editing old rows must stay possible). */
export interface IActiveChecks {
  readonly category: boolean;
  readonly subcategory: boolean;
  readonly item: boolean;
  readonly customer: boolean;
  readonly paymentMethod: boolean;
}

export const CHECK_ALL_ACTIVE: IActiveChecks = {
  category: true,
  subcategory: true,
  item: true,
  customer: true,
  paymentMethod: true,
};

export interface IResolvedReferences {
  readonly itemStandardCost: string | null;
}

const missing = (field: string, label: string): ApiError =>
  validationFailed([
    { field, code: DetailCode.NotFoundOrInactive, message: `${label} was not found.` },
  ]);

const inactive = (field: string, label: string): ApiError =>
  new ApiError(422, ErrorCode.ReferenceInactive, `${label} is no longer active.`, [
    {
      field,
      code: DetailCode.NotFoundOrInactive,
      message: `${label} is no longer active.`,
    } satisfies IFieldError,
  ]);

/**
 * Validates the master-data references of an income/expense (spec TXN-02 rules).
 *
 * The independent lookups run together, and each row is read with `FOR SHARE`: a concurrent
 * deactivation (an UPDATE) must wait for this transaction to finish, and one that already
 * committed is seen here, so a reference cannot be deactivated between check and insert.
 * Must be called inside the writing transaction for the lock to last until commit.
 */
export async function validateReferences(
  host: TOrmHost,
  input: IReferenceInput,
  active: IActiveChecks,
): Promise<IResolvedReferences> {
  const orm = host.orm.public;

  const [category, subcategory, item, customer, method] = await Promise.all([
    input.categoryId
      ? orm.Category.where({ id: input.categoryId }).forShare().first()
      : Promise.resolve(null),
    input.subcategoryId
      ? orm.Subcategory.where({ id: input.subcategoryId }).forShare().first()
      : Promise.resolve(null),
    input.itemId ? orm.Item.where({ id: input.itemId }).forShare().first() : Promise.resolve(null),
    input.customerId
      ? orm.Customer.where({ id: input.customerId }).forShare().first()
      : Promise.resolve(null),
    orm.PaymentMethod.where({ id: input.paymentMethodId }).forShare().first(),
  ]);

  if (input.categoryId === null) {
    if (input.subcategoryId || input.itemId) {
      throw validationFailed([
        {
          field: input.subcategoryId ? 'subcategoryId' : 'itemId',
          code: DetailCode.Mismatch,
          message: 'Choose a category first.',
        },
      ]);
    }
  } else {
    if (!category) {
      throw missing('categoryId', 'Category');
    }
    if (active.category && category.status !== EntityStatus.Active) {
      throw inactive('categoryId', 'Category');
    }
  }

  if (input.subcategoryId && category) {
    if (!subcategory) {
      throw missing('subcategoryId', 'Subcategory');
    }
    if (subcategory.categoryId !== category.id) {
      throw new ApiError(
        422,
        ErrorCode.SubcategoryNotInCategory,
        'The subcategory does not belong to the selected category.',
        [
          {
            field: 'subcategoryId',
            code: DetailCode.Mismatch,
            message: 'Choose a subcategory of this category.',
          },
        ],
      );
    }
    if (active.subcategory && subcategory.status !== EntityStatus.Active) {
      throw inactive('subcategoryId', 'Subcategory');
    }
  }

  let itemStandardCost: string | null = null;
  if (input.itemId) {
    if (!item) {
      throw missing('itemId', 'Item');
    }
    if (!category) {
      // An item needs a category to be matched against; without one there is nothing to match.
      throw validationFailed([
        { field: 'itemId', code: DetailCode.Mismatch, message: 'Choose a category first.' },
      ]);
    }
    const subcategoryMismatch =
      item.subcategoryId !== null && item.subcategoryId !== input.subcategoryId;
    if (item.categoryId !== category.id || subcategoryMismatch) {
      throw validationFailed([
        {
          field: 'itemId',
          code: DetailCode.Mismatch,
          message: 'The item does not belong to the selected category or subcategory.',
        },
      ]);
    }
    if (active.item && item.status !== EntityStatus.Active) {
      throw inactive('itemId', 'Item');
    }
    itemStandardCost = item.standardCost;
  }

  if (input.customerId) {
    if (!customer) {
      throw missing('customerId', 'Customer');
    }
    if (active.customer && customer.status !== EntityStatus.Active) {
      throw inactive('customerId', 'Customer');
    }
  }

  assertPaymentMethod(method, active.paymentMethod);
  return { itemStandardCost };
}

function assertPaymentMethod(
  method: { status: string } | null,
  mustBeActive: boolean,
): asserts method is { status: string } {
  if (!method) {
    throw missing('paymentMethodId', 'Payment method');
  }
  if (mustBeActive && method.status !== EntityStatus.Active) {
    throw inactive('paymentMethodId', 'Payment method');
  }
}

export async function validatePaymentMethod(
  host: TOrmHost,
  paymentMethodId: string,
  mustBeActive: boolean,
): Promise<void> {
  const method = await host.orm.public.PaymentMethod.where({ id: paymentMethodId })
    .forShare()
    .first();
  assertPaymentMethod(method, mustBeActive);
}
