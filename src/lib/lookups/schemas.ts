import { z } from 'zod';

/** GET /lookups takes no query parameters; anything supplied is rejected. */
export const lookupQuerySchema = z.strictObject({});
