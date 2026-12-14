/**
 * AUD-01 vocabulary. The spec filters on a coarse vocabulary (`update`, `cancel`, ...), while the
 * modules already write fine-grained codes (`transaction.updated`, `item.deactivated`, ...) and
 * those rows must not be rewritten. Each spec value therefore maps to the stored codes it covers.
 */

export const AuditPermission = { View: 'audit:view' } as const;

export const AuditEntityType = {
  Transaction: 'transaction',
  User: 'user',
  Role: 'role',
  Category: 'category',
  Subcategory: 'subcategory',
  Item: 'item',
  Customer: 'customer',
  PaymentMethod: 'payment_method',
  Business: 'business',
  DayClosing: 'day_closing',
  Device: 'device',
  Auth: 'auth',
  Export: 'export',
} as const;
export type TAuditEntityType = (typeof AuditEntityType)[keyof typeof AuditEntityType];

export const AuditAction = {
  Create: 'create',
  Update: 'update',
  Cancel: 'cancel',
  Refund: 'refund',
  Deactivate: 'deactivate',
  Reactivate: 'reactivate',
  Delete: 'delete',
  PermissionsChange: 'permissions_change',
  Login: 'login',
  LoginFailed: 'login_failed',
  PasswordReset: 'password_reset',
  Export: 'export',
} as const;
export type TAuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export interface IEntityTypeMatch {
  /** Stored `entity_type` values. */
  readonly entityTypes: readonly string[];
  /** Stored action codes that also belong to this spec entity type (rows with no entity type). */
  readonly actions?: readonly string[];
  /** Stored action prefix that belongs to this spec entity type (e.g. `auth.`). */
  readonly actionPrefix?: string;
}

export const ENTITY_TYPE_MATCH: Record<TAuditEntityType, IEntityTypeMatch> = {
  transaction: { entityTypes: ['transaction'] },
  user: { entityTypes: ['user'] },
  role: { entityTypes: ['role'] },
  category: { entityTypes: ['category'] },
  subcategory: { entityTypes: ['subcategory'] },
  item: { entityTypes: ['item'] },
  customer: { entityTypes: ['customer'] },
  payment_method: { entityTypes: ['payment_method'] },
  // The business module stores its audit rows under the table name.
  business: { entityTypes: ['business_settings', 'business'] },
  day_closing: { entityTypes: ['day_closing'] },
  device: { entityTypes: ['device'] },
  // Login/logout rows carry no entity type; session rows use 'session'.
  auth: { entityTypes: ['session'], actionPrefix: 'auth.' },
  export: {
    entityTypes: [],
    actions: ['transaction.exported', 'transaction.export_finished', 'report.exported'],
  },
};

/** Stored action codes behind each spec action. A code belongs to exactly one spec action. */
export const ACTION_CODES: Record<TAuditAction, readonly string[]> = {
  create: [
    'transaction.created',
    'transaction.imported',
    'category.created',
    'subcategory.created',
    'item.created',
    'customer.created',
    'user.create',
    'payment_method.created',
    'day_closing.closed',
    'device.registered',
  ],
  update: [
    'transaction.updated',
    'item.updated',
    'customer.updated',
    'user.profile_update',
    'auth.profile_update',
    'category.renamed',
    'category.reordered',
    'category.kind_changed',
    'subcategory.renamed',
    'subcategory.reordered',
    'payment_method.updated',
    'business.updated',
    'business.setup_completed',
    'device.reassigned',
  ],
  cancel: ['transaction.cancelled', 'refund.cancelled'],
  refund: ['refund.created'],
  deactivate: [
    'user.deactivate',
    'category.deactivated',
    'subcategory.deactivated',
    'item.deactivated',
    'customer.deactivated',
    'payment_method.deactivated',
  ],
  reactivate: [
    'user.reactivate',
    'category.reactivated',
    'subcategory.reactivated',
    'item.reactivated',
    'customer.reactivated',
    'payment_method.reactivated',
  ],
  delete: [
    'category.deleted',
    'item.deleted',
    'subcategory.deleted',
    'transaction.deleted',
    'customer.deleted',
    'user.deleted',
    'device.unregistered',
  ],
  permissions_change: ['user.permissions_update', 'user.role_change'],
  login: ['auth.login'],
  // Not written by the auth module yet; kept so the filter is valid and forward compatible.
  login_failed: ['auth.login_failed'],
  password_reset: ['user.reset_password'],
  export: ['transaction.exported', 'transaction.export_finished', 'report.exported'],
};

/** Reverse lookups used when serialising rows. */
export const SPEC_ACTION_OF: ReadonlyMap<string, TAuditAction> = new Map(
  (Object.entries(ACTION_CODES) as [TAuditAction, readonly string[]][]).flatMap(([spec, codes]) =>
    codes.map((code): [string, TAuditAction] => [code, spec]),
  ),
);
export const SPEC_ENTITY_OF: Readonly<Record<string, string>> = { session: 'auth' };

export const REDACTED = '[REDACTED]';
/** Keys whose values are never returned, wherever they appear inside changes/metadata. */
export const SENSITIVE_KEY =
  /pass(word)?|secret|token|hash|authorization|cookie|api[-_]?key|otp|pin$/i;
