import { z } from 'zod';

import { intParam } from './validation';

/** Spec section 15: one vocabulary for every list endpoint. */
export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;
/** With MAX_PAGE_LIMIT this caps OFFSET at 1,000,000 rows; deeper paging is refused (422). */
export const MAX_PAGE = 10_000;
export const MIN_SEARCH_LENGTH = 2;
export const MAX_SEARCH_LENGTH = 100;

/** Shared `page` / `limit` fields. Spread into an endpoint's query object schema. */
export const paginationFields = {
  page: intParam(1, MAX_PAGE).default(DEFAULT_PAGE),
  limit: intParam(1, MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
};
export const PaginationQuery = z.object(paginationFields);

/** Trimmed 2-100 char search; a blank value means "no search". */
export const searchField = z.preprocess(
  value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(MIN_SEARCH_LENGTH).max(MAX_SEARCH_LENGTH).optional(),
);

export const SortOrder = {
  Asc: 'asc',
  Desc: 'desc',
} as const;
export type TSortOrder = (typeof SortOrder)[keyof typeof SortOrder];

export const sortOrderField = z.enum([SortOrder.Asc, SortOrder.Desc]);

/** Whitelisted `sortBy` for one endpoint (unknown value -> 400 BAD_REQUEST). */
export const sortByField = <TValues extends readonly [string, ...string[]]>(
  values: TValues,
  fallback: TValues[number],
): z.ZodDefault<z.ZodEnum<{ readonly [K in TValues[number]]: K }>> =>
  z.enum(values).default(fallback);

export interface IPageRequest {
  readonly page: number;
  readonly limit: number;
  readonly sortBy?: string;
  readonly sortOrder?: TSortOrder;
  /** The filters the server actually applied (resolved defaults included). */
  readonly appliedFilters?: Record<string, unknown>;
  /** Endpoint-specific extras (e.g. record scope), merged into `meta`. */
  readonly extraMeta?: Record<string, unknown>;
}

export interface IPageMeta {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
  readonly hasNextPage: boolean;
  readonly sortBy?: string;
  readonly sortOrder?: TSortOrder;
  readonly appliedFilters?: Record<string, unknown>;
  readonly [extra: string]: unknown;
}

export interface IPageWindow {
  readonly offset: number;
  readonly limit: number;
}

export const offsetOf = (page: number, limit: number): number => (page - 1) * limit;

/**
 * Offset pagination: asks the endpoint for one page and builds the `meta` block (never `data`).
 * `requestId` is added by the HTTP layer's `success()`.
 */
export async function paginate<TItem>(
  request: IPageRequest,
  fetchPage: (window: IPageWindow) => Promise<{ items: TItem[]; total: number }>,
): Promise<{ items: TItem[]; meta: IPageMeta }> {
  const { items, total } = await fetchPage({
    offset: offsetOf(request.page, request.limit),
    limit: request.limit,
  });
  const totalPages = Math.max(1, Math.ceil(total / request.limit));
  return {
    items,
    meta: {
      page: request.page,
      limit: request.limit,
      total,
      totalPages,
      hasNextPage: request.page < totalPages,
      ...(request.sortBy ? { sortBy: request.sortBy } : {}),
      ...(request.sortOrder ? { sortOrder: request.sortOrder } : {}),
      ...(request.appliedFilters ? { appliedFilters: request.appliedFilters } : {}),
      ...request.extraMeta,
    },
  };
}
