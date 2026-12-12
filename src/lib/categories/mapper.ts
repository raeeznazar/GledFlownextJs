import type { TEntityStatus } from '../common/constants';

export interface ISubcategoryRow {
  readonly id: string;
  readonly categoryId: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly status: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface ICategoryRow {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly status: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface INestedSubcategory {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly status: TEntityStatus;
}

export interface ICategoryDto {
  readonly id: string;
  readonly name: string;
  readonly sortOrder: number;
  readonly status: TEntityStatus;
  readonly subcategories?: readonly INestedSubcategory[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A subcategory as shown when editing: `removable` is false when deleting it would fail. */
export interface ISubcategoryWithUsage extends INestedSubcategory {
  readonly transactionCount: number;
  readonly itemCount: number;
  readonly removable: boolean;
}

export interface ICategoryUsageDto {
  readonly transactionCount: number;
  readonly itemCount: number;
  readonly activeSubcategoryCount: number;
  readonly lastUsedAt: string | null;
  /** True when nothing references the category or its subcategories, so it can be deleted. */
  readonly removable: boolean;
}

export interface ICategoryDetailDto extends Omit<ICategoryDto, 'subcategories'> {
  readonly subcategories: readonly ISubcategoryWithUsage[];
  readonly usage: ICategoryUsageDto;
}

export interface ISubcategoryDto extends INestedSubcategory {
  readonly categoryId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const toNestedSubcategory = (row: ISubcategoryRow): INestedSubcategory => ({
  id: row.id,
  name: row.name,
  sortOrder: row.sortOrder,
  status: row.status as TEntityStatus,
});

export const toSubcategoryDto = (row: ISubcategoryRow): ISubcategoryDto => ({
  id: row.id,
  categoryId: row.categoryId,
  name: row.name,
  sortOrder: row.sortOrder,
  status: row.status as TEntityStatus,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** Category DTO (spec 7.1). `subcategories` is omitted entirely when nesting is off. */
export const toCategoryDto = (
  row: ICategoryRow,
  subcategories?: readonly ISubcategoryRow[],
): ICategoryDto => ({
  id: row.id,
  name: row.name,
  sortOrder: row.sortOrder,
  status: row.status as TEntityStatus,
  ...(subcategories ? { subcategories: subcategories.map(toNestedSubcategory) } : {}),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
