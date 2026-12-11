import { z } from 'zod';

import { escapeLike } from '../common/db-helpers';
import { formatMoney, isValidMoneyString } from '../transactions/money';

import { MIN_PHONE_SEARCH_DIGITS } from './constants';

export interface ISearchTerms {
  /** `%text%` with LIKE wildcards escaped: matched literally, case-insensitively (ILIKE). */
  readonly text: string;
  /** `%digits%` when the query looks like a phone number (formatting stripped), else null. */
  readonly phone: string | null;
  /** Two-decimal amount for an exact `total` match when the query is a number, else null. */
  readonly amount: string | null;
  /** Lowercased UUID for an exact primary-key match, else null. */
  readonly id: string | null;
}

const PHONE_SHAPE = /^\+?[\d\s\-()]+$/;
const AMOUNT_SHAPE = /^\d+(\.\d{1,2})?$/;
const uuidSchema = z.uuid();

/** Derives every matching strategy from the trimmed query once, so repositories stay dumb. */
export function buildSearchTerms(query: string): ISearchTerms {
  const digits = query.replace(/\D/g, '');
  const isPhone = PHONE_SHAPE.test(query) && digits.length >= MIN_PHONE_SEARCH_DIGITS;
  const isAmount = AMOUNT_SHAPE.test(query) && isValidMoneyString(query);
  return {
    text: `%${escapeLike(query)}%`,
    phone: isPhone ? `%${digits}%` : null,
    amount: isAmount ? formatMoney(query) : null,
    id: uuidSchema.safeParse(query).success ? query.toLowerCase() : null,
  };
}
