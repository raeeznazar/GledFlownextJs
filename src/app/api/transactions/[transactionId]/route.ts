import type { NextRequest, NextResponse } from "next/server";

import { handleRoute, readJsonBody, success } from "@/lib/common/http";
import { parseBody } from "@/lib/common/validation";
import { ExpensePermission, TransactionPermission } from "@/lib/transactions/constants";
import { editSchema } from "@/lib/transactions/schemas";
import {
  deleteTransaction,
  editTransaction,
  getTransaction,
} from "@/lib/transactions/transaction.service";
import { parseTransactionId } from "@/lib/transactions/validation";

interface IRouteParams {
  readonly params: Promise<{ transactionId: string }>;
}

// TXN-03 — Transaction detail (drawer).
export function GET(
  req: NextRequest,
  { params }: IRouteParams,
): Promise<NextResponse> {
  return handleRoute(
    req,
    [
      TransactionPermission.ViewOwn,
      TransactionPermission.ViewAll,
      ExpensePermission.ViewOwn,
      ExpensePermission.ViewAll,
    ],
    async ({ actor, requestId }) => {
      const id = parseTransactionId((await params).transactionId);
      return success(await getTransaction(actor, id), requestId);
    },
  );
}

// TXN-04 — Edit (audited, optimistic-locked).
export function PATCH(
  req: NextRequest,
  { params }: IRouteParams,
): Promise<NextResponse> {
  return handleRoute(
    req,
    [
      TransactionPermission.EditOwn,
      TransactionPermission.EditAll,
      ExpensePermission.EditOwn,
      ExpensePermission.EditAll,
    ],
    async ({ actor, audit, requestId }) => {
      const id = parseTransactionId((await params).transactionId);
      const input = parseBody(editSchema, await readJsonBody(req));
      return success(await editTransaction(actor, audit, id, input), requestId);
    },
  );
}

// TXN-07 — Permanent delete (admin only); an income with refunds must lose its refunds first.
export function DELETE(
  req: NextRequest,
  { params }: IRouteParams,
): Promise<NextResponse> {
  return handleRoute(
    req,
    [TransactionPermission.Delete, ExpensePermission.Delete],
    async ({ actor, audit, requestId }) => {
      const id = parseTransactionId((await params).transactionId);
      return success(await deleteTransaction(actor, audit, id), requestId);
    },
  );
}
