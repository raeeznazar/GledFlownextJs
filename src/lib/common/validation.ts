import { z } from 'zod';

import { badRequest, validationFailed, type IFieldError } from './errors';

/** Stable, contract-level codes for field-level error details. */
export const DetailCode = {
  Required: 'REQUIRED',
  InvalidFormat: 'INVALID_FORMAT',
  TooShort: 'TOO_SHORT',
  TooLong: 'TOO_LONG',
  MustBePositive: 'MUST_BE_POSITIVE',
  OutOfRange: 'OUT_OF_RANGE',
  NotFoundOrInactive: 'NOT_FOUND_OR_INACTIVE',
  InFuture: 'IN_FUTURE',
  NotAllowed: 'NOT_ALLOWED',
  Mismatch: 'MISMATCH',
} as const;

const DETAIL_PARAM = 'detailCode';

const DEFAULT_MESSAGES: Record<string, string> = {
  [DetailCode.Required]: 'This field is required.',
  [DetailCode.InvalidFormat]: 'This value is not valid.',
  [DetailCode.TooShort]: 'This value is too short.',
  [DetailCode.TooLong]: 'This value is too long.',
  [DetailCode.MustBePositive]: 'Enter a value greater than 0.',
  [DetailCode.OutOfRange]: 'This value is out of range.',
  [DetailCode.InFuture]: 'The date cannot be in the future.',
  [DetailCode.NotAllowed]: 'This field is not allowed here.',
};

type TIssue = z.core.$ZodIssue;

/** Adds a custom issue carrying a stable, contract-level detail code. */
export const addCoded = (ctx: z.RefinementCtx, code: string, message: string): void => {
  ctx.addIssue({ code: 'custom', message, params: { [DETAIL_PARAM]: code } });
};

function issueToDetails(issue: TIssue): IFieldError[] {
  const field = issue.path.map(String).join('.');
  if (issue.code === 'unrecognized_keys') {
    return issue.keys.map(key => ({
      field: field ? `${field}.${key}` : key,
      code: DetailCode.NotAllowed,
      message: DEFAULT_MESSAGES[DetailCode.NotAllowed] as string,
    }));
  }
  let code: string = DetailCode.InvalidFormat;
  if (issue.code === 'custom') {
    const params = (issue as { params?: Record<string, unknown> }).params;
    code = String(params?.[DETAIL_PARAM] ?? DetailCode.InvalidFormat);
  } else if (issue.code === 'invalid_type' && /received undefined/.test(issue.message)) {
    code = DetailCode.Required;
  } else if (issue.code === 'too_small') {
    code = DetailCode.TooShort;
  } else if (issue.code === 'too_big') {
    code = DetailCode.TooLong;
  }
  const message = issue.code === 'custom' ? issue.message : (DEFAULT_MESSAGES[code] as string);
  return [{ field: field || 'body', code, message }];
}

export const zodToDetails = (error: z.ZodError): IFieldError[] =>
  error.issues.flatMap(issueToDetails);

/** Parses a JSON body with a schema; failures become a 422 with field-level details. */
export function parseBody<TSchema extends z.ZodType>(
  schema: TSchema,
  body: unknown,
): z.output<TSchema> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw validationFailed(zodToDetails(result.error));
  }
  return result.data;
}

/**
 * Query-string validation. Unknown parameters are ignored (forward compatibility); invalid
 * values of known parameters are a 400 with field-level details.
 */
export function parseQuery<TSchema extends z.ZodType>(
  schema: TSchema,
  params: URLSearchParams,
): z.output<TSchema> {
  const result = schema.safeParse(Object.fromEntries(params.entries()));
  if (!result.success) {
    throw badRequest('One or more query parameters are invalid.', zodToDetails(result.error));
  }
  return result.data;
}

/** Whole-number query parameter within [min, max] (query values arrive as strings). */
export const intParam = (min: number, max: number): z.ZodType<number> =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(min).max(max));
