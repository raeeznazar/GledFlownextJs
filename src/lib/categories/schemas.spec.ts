import { describe, expect, it } from 'vitest';

import { mapUniqueViolation } from './errors';
import {
  categoryCreateSchema,
  categoryListQuerySchema,
  categoryUpdateSchema,
  parseId,
  subcategoryCreateSchema,
  subcategoryUpdateSchema,
} from './schemas';

describe('category schemas', () => {
  it('trims names and enforces 2-60 characters', () => {
    expect(categoryCreateSchema.parse({ name: '  Lamination ' }).name).toBe('Lamination');
    expect(categoryCreateSchema.safeParse({ name: ' a ' }).success).toBe(false);
    expect(categoryCreateSchema.safeParse({ name: 'x'.repeat(61) }).success).toBe(false);
    expect(categoryCreateSchema.safeParse({ name: 'x'.repeat(60) }).success).toBe(true);
  });

  it('defaults subcategories to none and trims the names given', () => {
    expect(categoryCreateSchema.parse({ name: 'Printing' }).subcategories).toEqual([]);
    expect(
      categoryCreateSchema.parse({ name: 'Printing', subcategories: [' Colour print ', 'B&W print'] })
        .subcategories,
    ).toEqual(['Colour print', 'B&W print']);
  });

  it('rejects duplicate (any casing), too short, too many and non-array subcategories', () => {
    const parse = (subcategories: unknown): boolean =>
      categoryCreateSchema.safeParse({ name: 'Printing', subcategories }).success;
    expect(parse(['Colour', 'COLOUR'])).toBe(false);
    expect(parse(['x'])).toBe(false);
    expect(parse('Colour')).toBe(false);
    expect(parse(Array.from({ length: 51 }, (_, index) => `Sub ${index}`))).toBe(false);
    expect(parse(Array.from({ length: 50 }, (_, index) => `Sub ${index}`))).toBe(true);
  });

  it('no longer accepts a category kind', () => {
    expect(categoryCreateSchema.safeParse({ name: 'Printing', kind: 'income' }).success).toBe(false);
    expect(categoryUpdateSchema.safeParse({ kind: 'expense' }).success).toBe(false);
  });

  it('rejects server-owned and unknown fields', () => {
    for (const extra of ['id', 'status', 'createdAt', 'updatedAt', 'businessId', 'createdBy', 'updatedBy']) {
      expect(categoryCreateSchema.safeParse({ name: 'Valid', [extra]: 'x' }).success).toBe(false);
    }
    expect(subcategoryCreateSchema.safeParse({ name: 'Valid', categoryId: 'x' }).success).toBe(false);
    expect(subcategoryUpdateSchema.safeParse({ categoryId: 'x' }).success).toBe(false);
  });

  it('requires at least one field on update', () => {
    expect(categoryUpdateSchema.safeParse({}).success).toBe(false);
    expect(subcategoryUpdateSchema.safeParse({}).success).toBe(false);
    expect(categoryUpdateSchema.safeParse({ name: 'Printing' }).success).toBe(true);
    expect(subcategoryUpdateSchema.safeParse({ sortOrder: 0 }).success).toBe(true);
  });

  it('validates sortOrder as a non-negative integer', () => {
    expect(categoryCreateSchema.safeParse({ name: 'Valid', sortOrder: 1.5 }).success).toBe(false);
    expect(categoryCreateSchema.safeParse({ name: 'Valid', sortOrder: -1 }).success).toBe(false);
  });

  it('applies list query defaults and rejects bad enums', () => {
    expect(categoryListQuerySchema.parse({})).toEqual({ status: 'active', include: 'subcategories' });
    expect(categoryListQuerySchema.safeParse({ status: 'deleted' }).success).toBe(false);
    expect(categoryListQuerySchema.safeParse({ include: 'items' }).success).toBe(false);
  });

  it('parses path ids as UUIDs (422 otherwise)', () => {
    const id = '0190a1c2-3b4d-7e5f-8a6b-1c2d3e4f5a6b';
    expect(parseId(id.toUpperCase(), 'categoryId')).toBe(id);
    expect(() => parseId('nope', 'categoryId')).toThrowError(/Some fields/);
  });
});

describe('mapUniqueViolation', () => {
  it('maps the category and subcategory unique indexes to their 409 codes', () => {
    const category = mapUniqueViolation(new Error('duplicate key value violates unique constraint "categories_name_lower_unique_e40b0be1"'));
    expect(category).toMatchObject({ status: 409, code: 'CATEGORY_NAME_TAKEN' });
    const sub = mapUniqueViolation({ cause: { code: '23505', message: 'subcategories_category_name_lower_unique_e23def8d' } });
    expect(sub).toMatchObject({ status: 409, code: 'SUBCATEGORY_NAME_TAKEN' });
  });

  it('passes unrelated errors through untouched', () => {
    const other = new Error('connection reset');
    expect(mapUniqueViolation(other)).toBe(other);
  });
});
