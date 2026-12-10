import type { Scalars } from "@prisma/orm-postgres/family-contract/types";

import type { Models } from "@/prisma/contract";

type BusinessRow = Scalars<Models.public_BusinessSettings>;

export function mapBusinessToResponse(business: BusinessRow | null) {
  if (!business) return null;

  return {
    id: business.id,
    name: business.name,
    businessType: business.businessType,
    currency: business.currency,
    timezone: business.timezone,
    setupCompleted: business.setupCompleted,
  };
}
