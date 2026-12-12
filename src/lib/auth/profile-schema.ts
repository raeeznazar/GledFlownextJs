import { z } from "zod";

import { emailFieldSchema } from "@/lib/users/schemas";

// name's max length mirrors the users.name column (varchar(160)); phone has no
// project-wide format policy yet, so only light trimming applies.
// `currentPassword` is only consulted when the login email actually changes (see the route).
export const updateProfileSchema = z.strictObject({
  name: z.string().trim().min(1, "Name is required").max(160, "Name is too long").optional(),
  phone: z.string().trim().min(7, "Enter a valid phone number").nullable().optional(),
  email: emailFieldSchema.nullable().optional(),
  currentPassword: z.string().min(1, "Enter your current password").optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
