import { z } from 'zod';

import { isRealCalendarDate } from '../common/dates';
import { validationFailed } from '../common/errors';
import { paginationFields, SortOrder, sortOrderField } from '../common/pagination';
import { addCoded, DetailCode, zodToDetails } from '../common/validation';

import {
  AuditAction,
  AuditEntityType,
  type TAuditAction,
  type TAuditEntityType,
} from './constants';

const ENTITY_TYPES = Object.values(AuditEntityType) as [TAuditEntityType, ...TAuditEntityType[]];
const ACTIONS = Object.values(AuditAction) as [TAuditAction, ...TAuditAction[]];

const realDate = z
  .string()
  .refine(isRealCalendarDate, { message: 'Use a real calendar date as YYYY-MM-DD.' });

export const auditLogQuerySchema = z
  .object({
    ...paginationFields,
    entityType: z.enum(ENTITY_TYPES).optional(),
    entityId: z.string().uuid().optional(),
    actorId: z.string().uuid().optional(),
    action: z.enum(ACTIONS).optional(),
    startDate: realDate.optional(),
    endDate: realDate.optional(),
    sortOrder: sortOrderField.default(SortOrder.Desc),
  })
  .superRefine((value, ctx) => {
    if (value.startDate && value.endDate && value.startDate > value.endDate) {
      addCoded(ctx, DetailCode.OutOfRange, 'startDate must not be after endDate.');
    }
  });

export type TAuditLogQuery = z.output<typeof auditLogQuerySchema>;

/**
 * Spec AUD-01 requires any invalid query value to be 422 VALIDATION_FAILED with field details,
 * so this does NOT use the shared `parseQuery` (that one answers 400 BAD_REQUEST).
 */
export function parseAuditLogQuery(params: URLSearchParams): TAuditLogQuery {
  const result = auditLogQuerySchema.safeParse(Object.fromEntries(params.entries()));
  if (!result.success) {
    throw validationFailed(zodToDetails(result.error));
  }
  return result.data;
}
