import { CustomerPermission } from "./constants";

/**
 * Who may edit a customer: anyone with `customer:edit`, and also whoever can add customers
 * (`customer:create`) for the customers they added themselves.
 */
export const canEditCustomer = (
  permissions: readonly string[],
  userId: string,
  createdById: string | null,
): boolean =>
  permissions.includes(CustomerPermission.Edit) ||
  (permissions.includes(CustomerPermission.Create) &&
    createdById !== null &&
    createdById === userId);
