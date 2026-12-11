interface IBusinessRow {
  readonly id: string;
  readonly name: string;
  readonly businessType: string;
  readonly currency: string;
  readonly timezone: string;
  readonly setupCompleted: boolean;
  readonly logoUrl: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** BIZ-01: the full profile. */
export const toBusinessJson = (row: IBusinessRow) => ({
  id: row.id,
  name: row.name,
  businessType: row.businessType,
  currency: row.currency,
  timezone: row.timezone,
  setupCompleted: row.setupCompleted,
  logoUrl: row.logoUrl,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/** BIZ-02: the documented subset after an update. */
export const toBusinessUpdateJson = (row: IBusinessRow) => ({
  id: row.id,
  name: row.name,
  businessType: row.businessType,
  currency: row.currency,
  timezone: row.timezone,
  setupCompleted: row.setupCompleted,
  updatedAt: row.updatedAt.toISOString(),
});
