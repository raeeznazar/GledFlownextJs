import { DEFAULT_LIST_STATUSES, ListScope, SortField, type TListScope } from './constants';
import { isDateOnly, resolvePreset, startOfZonedDay } from './date-range';
import type { ITransactionFilter, ITransactionSort } from './repository';
import type { TExportQuery, TListQuery } from './schemas';
import { scopeUserId } from './scope.service';

type TFilterQuery = Omit<TListQuery, 'page' | 'limit'> | Omit<TExportQuery, 'format'>;

export interface IResolvedFilters {
  readonly filter: ITransactionFilter;
  readonly sort: ITransactionSort;
  /** Echo of what the server actually applied (spec 13.2 appliedFilters). */
  readonly applied: Record<string, unknown>;
}

const dayAfter = (dateOnly: string, timeZone: string): Date => {
  const [year, month, day] = dateOnly.split('-').map(Number);
  const next = new Date(Date.UTC(year as number, (month as number) - 1, (day as number) + 1));
  return startOfZonedDay(
    { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() },
    timeZone,
  );
};

const parseYmd = (value: string): { year: number; month: number; day: number } => {
  const [year, month, day] = value.split('-').map(Number);
  return { year: year as number, month: month as number, day: day as number };
};

/**
 * Single source of truth for list and export filtering. The record scope is applied here:
 * a `view_own` caller is always pinned to their own records and any `recordedById` they
 * send is ignored (and reported as such in `applied`).
 */
export function resolveFilters(
  query: TFilterQuery,
  scope: TListScope,
  userId: string,
  timeZone: string,
): IResolvedFilters {
  let from: Date | null = null;
  let toExclusive: Date | null = null;
  let toInclusive: Date | null = null;
  const applied: Record<string, unknown> = {};

  if (query.datePreset) {
    const range = resolvePreset(query.datePreset, timeZone);
    from = range.from;
    toExclusive = range.toExclusive;
    applied['datePreset'] = query.datePreset;
    applied['dateFrom'] = range.dateFrom;
    applied['dateTo'] = range.dateTo;
  } else {
    if (query.dateFrom) {
      from = isDateOnly(query.dateFrom)
        ? startOfZonedDay(parseYmd(query.dateFrom), timeZone)
        : new Date(query.dateFrom);
      applied['dateFrom'] = query.dateFrom;
    }
    if (query.dateTo) {
      if (isDateOnly(query.dateTo)) {
        toExclusive = dayAfter(query.dateTo, timeZone);
      } else {
        toInclusive = new Date(query.dateTo);
      }
      applied['dateTo'] = query.dateTo;
    }
  }

  const statuses = query.status ?? [...DEFAULT_LIST_STATUSES];
  const ownScope = scope === ListScope.Own;
  const recordedByIds = ownScope ? undefined : query.recordedById;

  const lists: Array<[string, readonly string[] | undefined]> = [
    ['type', query.type],
    ['categoryId', query.categoryId],
    ['subcategoryId', query.subcategoryId],
    ['itemId', query.itemId],
    ['customerId', query.customerId],
    ['paymentMethodId', query.paymentMethodId],
  ];
  for (const [name, values] of lists) {
    if (values) {
      applied[name] = values;
    }
  }
  applied['status'] = statuses;
  if (query.search) {
    applied['search'] = query.search;
  }
  if (query.refundable !== undefined) {
    applied['refundable'] = query.refundable;
  }
  if (ownScope) {
    applied['recordedById'] = [userId];
  } else if (recordedByIds) {
    applied['recordedById'] = recordedByIds;
  }

  const filter: ITransactionFilter = {
    scopeUserId: scopeUserId(scope, userId),
    search: query.search,
    types: query.type,
    statuses,
    from,
    toExclusive,
    toInclusive,
    categoryIds: query.categoryId,
    subcategoryIds: query.subcategoryId,
    itemIds: query.itemId,
    customerIds: query.customerId,
    paymentMethodIds: query.paymentMethodId,
    recordedByIds,
    refundable: query.refundable,
  };
  const sort: ITransactionSort = {
    sortBy: query.sortBy ?? SortField.OccurredAt,
    sortOrder: query.sortOrder ?? 'desc',
  };
  return { filter, sort, applied };
}
