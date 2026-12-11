import { z } from 'zod';

import { intParam } from '../common/validation';

import {
  DEFAULT_GROUP_LIMIT,
  MAX_GROUP_LIMIT,
  MAX_QUERY_LENGTH,
  MIN_QUERY_LENGTH,
} from './constants';

/** `q` is trimmed before the length rules apply, so "  a " is too short rather than valid. */
export const searchQuerySchema = z.object({
  q: z.string().trim().min(MIN_QUERY_LENGTH).max(MAX_QUERY_LENGTH),
  limit: intParam(1, MAX_GROUP_LIMIT).default(DEFAULT_GROUP_LIMIT),
});

export type TSearchQuery = z.output<typeof searchQuerySchema>;
