import { z } from "zod";

import { EntityStatus, StatusFilter } from "../common/constants";
import { validationFailed } from "../common/errors";
import {
  SortOrder,
  paginationFields,
  searchField,
  sortByField,
  sortOrderField,
} from "../common/pagination";
import { normalizePhoneToE164 } from "../users/phone";

import {
  CUSTOMER_SORT_FIELDS,
  CustomerSortField,
  MAX_EMAIL_LENGTH,
  MAX_NAME_LENGTH,
  MAX_COMPANY_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_PHONE_INPUT_LENGTH,
  MIN_NAME_LENGTH,
} from "./constants";

const nameField = z.string().trim().min(MIN_NAME_LENGTH).max(MAX_NAME_LENGTH);

/** Blank optional strings are treated as "no value" (null). */
const blankToNull = (value: unknown): unknown =>
  typeof value === "string" && value.trim() === "" ? null : value;

const phoneField = z.preprocess(
  blankToNull,
  z
    .string()
    .max(MAX_PHONE_INPUT_LENGTH)
    .transform((value, ctx): string => {
      const normalized = normalizePhoneToE164(value);
      if (!normalized) {
        ctx.addIssue({
          code: "custom",
          message:
            "Enter a valid phone number (E.164, or 10 digits for India).",
        });
        return z.NEVER;
      }
      return normalized;
    })
    .nullable(),
);

const emailField = z.preprocess(
  blankToNull,
  z
    .string()
    .trim()
    .toLowerCase()
    .max(MAX_EMAIL_LENGTH)
    .pipe(z.email())
    .nullable(),
);

const companyField = z.preprocess(
  blankToNull,
  z.string().trim().max(MAX_COMPANY_LENGTH).nullable(),
);

const notesField = z.preprocess(
  blankToNull,
  z.string().trim().max(MAX_NOTES_LENGTH).nullable(),
);

/** Unknown keys (id, status, createdBy, businessId, ...) are rejected, never ignored. */
export const customerCreateSchema = z.strictObject({
  name: nameField,
  phone: phoneField.optional(),
  email: emailField.optional(),
  company: companyField.optional(),
  notes: notesField.optional(),
});

export const customerUpdateSchema = z
  .strictObject({
    name: nameField.optional(),
    phone: phoneField.optional(),
    email: emailField.optional(),
    company: companyField.optional(),
    notes: notesField.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update.",
  });

/** Unknown query params are ignored (spec 15); invalid values of known params are 400. */
export const customerListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  status: z
    .enum([EntityStatus.Active, EntityStatus.Inactive, StatusFilter.All])
    .default(EntityStatus.Active),
  sortBy: sortByField(CUSTOMER_SORT_FIELDS, CustomerSortField.Name),
  sortOrder: sortOrderField.default(SortOrder.Asc),
});

export type TCustomerCreate = z.output<typeof customerCreateSchema>;
export type TCustomerUpdate = z.output<typeof customerUpdateSchema>;
export type TCustomerListQuery = z.output<typeof customerListQuerySchema>;

export function parseCustomerId(value: string): string {
  const result = z.uuid().safeParse(value);
  if (!result.success) {
    throw validationFailed([
      {
        field: "customerId",
        code: "INVALID_FORMAT",
        message: "Must be a valid UUID.",
      },
    ]);
  }
  return result.data.toLowerCase();
}
