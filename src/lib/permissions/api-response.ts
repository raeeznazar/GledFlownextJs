import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

/** Existing envelope ({success, message, data, errors, code}) plus meta.requestId. */
export function newRequestId(): string {
  return `req_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

export function apiOk<TData>(
  data: TData,
  requestId: string,
  message = "Data fetched successfully"
): NextResponse {
  return NextResponse.json({ success: true, message, data, meta: { requestId } }, { status: 200 });
}

export function apiFail(
  message: string,
  status: number,
  code: string,
  requestId: string,
  errors?: Record<string, string[]>
): NextResponse {
  const body = { success: false, message, data: null, errors, code, meta: { requestId } };
  return NextResponse.json(body, { status });
}
