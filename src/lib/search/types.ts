export interface ITransactionHit {
  readonly id: string;
  readonly referenceNo: string;
  readonly type: string;
  readonly total: string;
  readonly occurredAt: string;
}

export interface ICustomerHit {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
}

export interface IItemHit {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly defaultPrice: string;
}

export interface IUserHit {
  readonly id: string;
  readonly name: string;
  readonly username: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly status: string;
  /** Null only if the relation cannot be resolved (the FK is required, so not expected). */
  readonly role: { readonly id: string; readonly name: string } | null;
}

/** A group is present only when the caller may search it (empty array = no matches). */
export interface ISearchResults {
  readonly transactions?: readonly ITransactionHit[];
  readonly customers?: readonly ICustomerHit[];
  readonly items?: readonly IItemHit[];
  readonly users?: readonly IUserHit[];
}
