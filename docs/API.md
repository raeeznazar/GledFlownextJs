# Gled Flow API reference

Every route under `src/app/api/**`, with its auth, parameters, request body and response shape.
Generated from a read of the route handlers, Zod schemas and mappers; example values (ids, dates,
amounts) are illustrative. Items marked **unverified** were not confirmed against a live response.
Keep this file in step with the code (see `CLAUDE.md`).

## Contents

1. [Conventions](#conventions)
2. [Auth, users, roles, permissions](#auth) (legacy envelope)
3. [Categories, items, customers, payment methods, business, day closings](#categories)
4. [Transactions](#transactions)
5. [Dashboard, analytics, reports, notifications, devices, audit logs, lookups, search](#dashboard)

## Conventions

**Base URL:** `http://localhost:3000` (dev). All paths below start with `/api`.

**Authentication:** `Authorization: Bearer <access token>` from `POST /api/auth/login`. Routes list the
permission keys they need; any one of the listed keys is enough. Permissions are checked server-side
and a failure is `403 PERMISSION_DENIED`. Own-vs-all record scope comes from the caller's permissions,
never from a parameter. `GET /api/lookups` needs only a valid session.

**Two response envelopes coexist.**

Domain routes (transactions, categories, items, customers, dashboard, analytics, reports, day-closings,
business, payment-methods, notifications, devices, audit-logs, lookups, search):

```json
{ "success": true, "data": {}, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

```json
{
  "success": false,
  "error": { "code": "VALIDATION_FAILED", "message": "Some fields need your attention.",
             "details": [{ "field": "name", "code": "REQUIRED", "message": "Name is required." }] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Legacy routes (auth, users, roles, permissions): `{ "success": true, "message": "...", "data": {} }`
and `{ "success": false, "message": "...", "data": null, "errors": { "field": ["..."] }, "code": "..." }`.

Every response carries an `X-Request-Id` header; send your own `X-Request-Id` (8-64 chars of
`A-Za-z0-9._-`) to correlate. Unexpected errors return `500 INTERNAL_ERROR` with no internals.

**Common errors (domain envelope):** `400 BAD_REQUEST` (invalid JSON, unknown query value),
`401` (missing or invalid token), `403 PERMISSION_DENIED`, `404 RESOURCE_NOT_FOUND`,
`422 VALIDATION_FAILED` (per-field `details`), `500 INTERNAL_ERROR`. Request bodies are strict:
unknown keys are rejected.

**Pagination (list endpoints):** query `page` (default 1, max 10000), `limit` (default 20, max 100),
`sortBy`, `sortOrder` (`asc|desc`), `search` (2-100 chars). The response adds to `meta`:

```json
{ "page": 1, "limit": 20, "total": 134, "totalPages": 7, "hasNextPage": true,
  "sortBy": "createdAt", "sortOrder": "desc", "appliedFilters": {} }
```

**Money** is a decimal string (`"1250.50"`), never a JSON number. **Dates** are ISO 8601; day-level
filters (`YYYY-MM-DD`) use the business timezone.

**Idempotency:** `POST /api/transactions` requires an `Idempotency-Key` header; see Transactions.

**Format below:** each endpoint lists its request body (if any), then one `**STATUS — label**`
heading per distinct response it can return, each followed by a complete example JSON body for
that exact response (legacy or domain envelope, as noted per section).

---

## Auth

Conventions for all four groups (auth, users, roles, permissions):

- Envelope (legacy, `src/lib/api-response.ts`): success `{ "success": true, "message": string, "data": ..., "meta"?: {...} }`; failure `{ "success": false, "message": string, "data": null, "errors"?: { "<field>": ["<CODE>", ...] }, "code"?: string }`.
- Roles and permissions routes (`withApiHandler`) use the same envelope plus `meta.requestId` (`req_` + 12 hex chars) on both success and failure.
- Bearer auth: `Authorization: Bearer <accessToken>`. Missing/bad token gives 401 `AUTH_TOKEN_INVALID`; expired token gives 401 `AUTH_TOKEN_EXPIRED`. A revoked/expired session or inactive user gives 401 `AUTH_TOKEN_INVALID` (message "Your session is invalid or has ended. Please log in again.").
- "Bearer + `user:manage`" routes additionally return 403 `FORBIDDEN` ("You do not have permission to perform this action.") and 500 (code `ROLE_NOT_FOUND`, message "Your account has no role assigned. Contact an administrator.") if the caller has no role.
- Refresh token: httpOnly cookie `refresh_token`, `Path=/api/auth`, `SameSite=Lax`, `Secure` in production.
- Routes other than login and roles/permissions have no catch-all; an unexpected exception yields Next.js's default 500 (body unverified).
- Common validation error: 422, `code: "VALIDATION_FAILED"`, `message: "Validation failed"`, `errors` keyed by field.

### POST /api/auth/login

Authenticates by email or username and starts a session.

- Auth: public.
- Path/query params: none.

**Request body**

```json
{ "identifier": "owner@example.com", "password": "Secret123", "rememberMe": true }
```

| Field | Type | Required | Constraints |
|---|---|---|---|
| identifier | string | yes | min 1; matched case-insensitively against email or username |
| password | string | yes | min 1 |
| rememberMe | boolean | no | default `false`; refresh cookie lives 30 days (env-tunable) if true, else 1 day |

**200 — success**

```json
{
  "success": true,
  "message": "Logged in successfully",
  "data": {
    "accessToken": "<jwt>",
    "accessTokenExpiresAt": "2026-12-11T10:15:00.000Z",
    "me": {
      "user": { "id": "uuid", "name": "Asha", "email": "owner@example.com", "username": null, "phone": "+919876543210",
                "status": "active", "mustChangePassword": false, "lastActiveAt": "2026-12-11T10:00:00.000Z", "createdAt": "2026-01-01T00:00:00.000Z" },
      "role": { "id": "uuid", "name": "Admin", "description": "Full business access", "experience": "operations", "status": "active" },
      "permissions": ["dashboard:view", "user:manage"],
      "permissionsVersion": 1,
      "business": { "id": "uuid", "name": "Acme", "businessType": "...", "currency": "INR", "timezone": "Asia/Kolkata", "setupCompleted": true }
    }
  }
}
```

Sets the `refresh_token` cookie. `business` is `null` when no business settings row exists. Access token TTL default 15 min (`ACCESS_TOKEN_TTL_SECONDS`).

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "password": ["Enter your password"] } }
```

No `code` on this route.

**401 — invalid identifier/password**

```json
{ "success": false, "message": "Invalid identifier or password", "data": null }
```

Returned for both an unknown user and a wrong password; no `code`.

**403 — inactive account**

```json
{ "success": false, "message": "Your account is inactive. Contact an administrator.", "data": null }
```

No `code`; checked after the password verifies.

**429 — rate limited**

```json
{ "success": false, "message": "Too many attempts. Please try again later.", "data": null, "code": "RATE_LIMITED" }
```

Key = IP + identifier; default 10 failures / 15 min.

**500 — no role assigned**

```json
{ "success": false, "message": "Your account has no role assigned. Contact an administrator.", "data": null }
```

No `code`.

**500 — internal/DB error**

```json
{ "success": false, "message": "Something went wrong.", "data": null }
```

Unhandled; no `code`.

### POST /api/auth/refresh

Rotates the refresh token and issues a new access token.

- Auth: public; requires the `refresh_token` cookie. No body.

**200 — success**

Same `data` shape as login (`accessToken`, `accessTokenExpiresAt`, `me`), message "Session refreshed successfully". A new cookie is set; the new session keeps the old session's expiry and `familyId`.

```json
{
  "success": true,
  "message": "Session refreshed successfully",
  "data": {
    "accessToken": "<jwt>",
    "accessTokenExpiresAt": "2026-12-11T10:30:00.000Z",
    "me": { "...": "..." }
  }
}
```

**401 — missing refresh token**

```json
{ "success": false, "message": "Refresh token is missing", "data": null }
```

No `code`. Cookie is not cleared in this case (there is no cookie to clear).

**401 — invalid or expired refresh token**

```json
{ "success": false, "message": "Invalid or expired refresh token", "data": null }
```

No `code`. Covers an unknown, revoked, or expired token. Cookie is cleared. Reuse of a revoked but unexpired token revokes the whole token family.

**403 — inactive account**

```json
{ "success": false, "message": "Your account is inactive. Contact an administrator.", "data": null }
```

No `code`. All of the user's sessions are revoked. Cookie is cleared.

**500 — no role assigned**

```json
{ "success": false, "message": "Your account has no role assigned. Contact an administrator.", "data": null }
```

No `code`. Cookie is not cleared.

### POST /api/auth/logout

Revokes the current refresh-token session and clears the cookie.

- Auth: public (uses the cookie if present). No body.

**200 — success**

```json
{ "success": true, "message": "Logged out successfully", "data": null }
```

Always succeeds, including with no cookie or an unknown cookie.

No other error responses are produced explicitly by this route.

### GET /api/auth/sessions

Lists the caller's active (non-revoked, unexpired) sessions, newest first.

- Auth: bearer (no permission key). Params/body: none.

**200 — success**

```json
{
  "success": true,
  "message": "Active sessions fetched successfully",
  "data": [
    { "id": "uuid", "createdAt": "2026-12-11T09:00:00.000Z", "lastUsedAt": null, "expiresAt": "2026-12-12T09:00:00.000Z", "isCurrent": true }
  ]
}
```

`lastUsedAt` is `string | null`. No pagination.

**401 — invalid/expired token**

```json
{ "success": false, "message": "Your session is invalid or has ended. Please log in again.", "data": null, "code": "AUTH_TOKEN_INVALID" }
```

Also occurs with `code: "AUTH_TOKEN_EXPIRED"` for an expired (but otherwise well-formed) token.

### DELETE /api/auth/sessions/{sessionId}

Revokes one of the caller's own sessions (sign out a device).

- Auth: bearer (no permission key).

**Path params**

| Name | Type | Constraints |
|---|---|---|
| sessionId | string | uuid |

**200 — success**

```json
{ "success": true, "message": "Session revoked successfully", "data": null }
```

Idempotent: an already-revoked session also returns 200. Revoking the current session is not blocked.

**401 — invalid/expired token**

```json
{ "success": false, "message": "Your session is invalid or has ended. Please log in again.", "data": null, "code": "AUTH_TOKEN_INVALID" }
```

Also occurs with `code: "AUTH_TOKEN_EXPIRED"`.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "sessionId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED" }
```

**404 — not found**

```json
{ "success": false, "message": "Resource not found", "data": null, "code": "RESOURCE_NOT_FOUND" }
```

Session is missing or belongs to another user.

### GET /api/auth/me

Returns the caller's profile, role, effective permissions and business.

- Auth: bearer (no permission key).

**200 — success**

Message "Current user fetched successfully". Response header `X-Permissions-Version: <int>`.

```json
{
  "success": true,
  "message": "Current user fetched successfully",
  "data": {
    "user": { "id": "uuid", "name": "Asha", "email": "owner@example.com", "username": null, "phone": null,
              "status": "active", "mustChangePassword": false, "lastActiveAt": "2026-12-11T10:00:00.000Z" },
    "role": { "id": "uuid", "name": "Admin", "experience": "operations", "isSystem": true },
    "permissions": ["dashboard:view"],
    "permissionsVersion": 3,
    "business": { "id": "uuid", "name": "Acme", "businessType": "...", "currency": "INR", "timezone": "Asia/Kolkata", "setupCompleted": true }
  }
}
```

`lastActiveAt` and `business` may be `null`. Note: this `me` shape differs from login's `me` (no `createdAt`; `role` has `isSystem` instead of `description`/`status`).

**401 — invalid/expired token**

```json
{ "success": false, "message": "Your session is invalid or has ended. Please log in again.", "data": null, "code": "AUTH_TOKEN_INVALID" }
```

Also occurs with `code: "AUTH_TOKEN_EXPIRED"`.

**500 — no role assigned**

```json
{ "success": false, "message": "Your account has no role assigned. Contact an administrator.", "data": null, "code": "ROLE_NOT_FOUND" }
```

### PATCH /api/auth/me

Updates the caller's own name and/or phone.

- Auth: bearer (no permission key). Body is a strict object; unknown keys are rejected; at least one field is required.

**Request body**

```json
{ "name": "Asha K", "phone": "+919876543210" }
```

| Field | Type | Required | Constraints |
|---|---|---|---|
| name | string | no | trimmed, 1-160 chars |
| phone | string or null | no | trimmed, min 7 chars; stored as given (no E.164 normalisation here); `null` clears it |

**200 — success**

```json
{
  "success": true,
  "message": "Profile updated successfully",
  "data": { "id": "uuid", "name": "Asha K", "email": "owner@example.com", "username": null, "phone": "+919876543210", "status": "active" }
}
```

**401 — invalid/expired token**

```json
{ "success": false, "message": "Your session is invalid or has ended. Please log in again.", "data": null, "code": "AUTH_TOKEN_INVALID" }
```

Also occurs with `code: "AUTH_TOKEN_EXPIRED"` — including when the session was revoked or the user is now inactive.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "name": ["Name is required"] }, "code": "VALIDATION_FAILED" }
```

Field errors are zod message strings (e.g. "Name is required"). Unknown keys and an empty body are reported under `errors.body`; an empty object gives `errors: { "body": ["AT_LEAST_ONE_FIELD_REQUIRED"] }`.

### POST /api/auth/change-password

Changes the caller's own password and revokes all their other sessions.

- Auth: bearer (no permission key).

**Request body**

```json
{ "currentPassword": "OldPass123", "newPassword": "NewPass456" }
```

| Field | Type | Required | Constraints |
|---|---|---|---|
| currentPassword | string | yes | min 1 |
| newPassword | string | yes | min 1; policy: 8-128 chars, at least one letter and one digit; must differ from current |

**200 — success**

```json
{ "success": true, "message": "Password changed successfully", "data": { "passwordChangedAt": "2026-12-11T10:00:00.000Z" } }
```

Clears `mustChangePassword`.

**401 — invalid/expired token**

```json
{ "success": false, "message": "Your session is invalid or has ended. Please log in again.", "data": null, "code": "AUTH_TOKEN_INVALID" }
```

Also occurs with `code: "AUTH_TOKEN_EXPIRED"`.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "newPassword": ["TOO_WEAK"] }, "code": "VALIDATION_FAILED" }
```

Other field messages: "Enter your current password" / "Enter a new password" (when empty), `newPassword: ["SAME_AS_CURRENT"]`, `currentPassword: ["INCORRECT"]`.

**429 — rate limited**

```json
{ "success": false, "message": "Too many attempts. Please try again later.", "data": null, "code": "RATE_LIMITED" }
```

Per user; default 5 failures / 15 min. A weak policy failure, a same-as-current failure, and a wrong-current-password failure all count as failures; this check happens after body validation.

## Users

All user routes require bearer + `user:manage` (see conventions above for the shared 401/403/500 behavior). `{userId}` must be a uuid; otherwise 422 `VALIDATION_FAILED`, `errors: { "userId": ["INVALID_FORMAT"] }`. An unknown user gives 404 `RESOURCE_NOT_FOUND` "Resource not found".

**Shared response shapes**

`UserSummary`: `{ id, name, email (string|null), username (string|null), phone (string|null, E.164), role: { id, name, experience: "operations"|"intelligence" }, status: "active"|"inactive", lastActiveAt (ISO|null), createdAt (ISO) }`.

`UserDetail` = `UserSummary` plus:

```json
{
  "mustChangePassword": false,
  "createdBy": { "id": "uuid", "name": "Admin" },
  "updatedAt": "2026-12-11T10:00:00.000Z",
  "deactivatedAt": null,
  "deactivatedBy": null,
  "deactivationReason": null,
  "stats": { "transactionsRecorded": 0 },
  "permissions": ["transaction:view_own"]
}
```

`createdBy`/`deactivatedBy` are `{ id, name } | null`; `stats.transactionsRecorded` is a placeholder, always `0`; `permissions` are effective keys (role defaults plus overrides).

### GET /api/users

Lists staff with search, filter, sort and pagination.

- Auth: bearer + `user:manage`.

**Query params**

| Name | Type | Default | Constraints |
|---|---|---|---|
| page | int | 1 | >= 1 |
| limit | int | 20 (`USER_LIST_DEFAULT_LIMIT`) | 1..100 (`USER_LIST_MAX_LIMIT`) |
| search | string | none | trimmed, 2-100 chars; case-insensitive substring over name, email, username, phone |
| roleId | uuid | none | |
| status | enum | `all` | `active`, `inactive`, `all` |
| sortBy | enum | `name` | `name`, `lastActiveAt`, `createdAt` |
| sortOrder | enum | `asc` | `asc`, `desc` |

**200 — success**

```json
{
  "success": true,
  "message": "Users fetched successfully",
  "data": [
    { "id": "uuid", "name": "Ravi", "email": "ravi@example.com", "username": null, "phone": null,
      "role": { "id": "uuid", "name": "Cashier", "experience": "operations" }, "status": "active",
      "lastActiveAt": null, "createdAt": "2026-12-01T00:00:00.000Z" }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1, "hasNextPage": false, "sortBy": "name", "sortOrder": "asc" }
}
```

**401/403** — see conventions above.

**400 — validation failed (query)**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "limit": ["TOO_LARGE"] }, "code": "BAD_REQUEST" }
```

Note the status is 400 here, not 422, and `errors` is keyed by query param.

### POST /api/users

Creates a staff account with a role and optional permission set (USR-02).

- Auth: bearer + `user:manage`.

**Request body**

```json
{
  "name": "Ravi Kumar", "email": "ravi@example.com", "username": "ravi", "phone": "9876543210",
  "roleId": "uuid", "permissions": ["transaction:view_own"], "temporaryPassword": "Temp1234"
}
```

| Field | Type | Required | Constraints |
|---|---|---|---|
| name | string | yes | trimmed, 2-100 (`NAME_TOO_SHORT`/`NAME_TOO_LONG`) |
| email | string or null | one of email/username | trimmed, lowercased, valid email (`INVALID_FORMAT`) |
| username | string or null | one of email/username | trimmed, lowercased, 3-30, `[a-z0-9._-]` (`TOO_SHORT`/`TOO_LONG`/`INVALID_FORMAT`) |
| phone | string or null | no | normalised to E.164: `+` then 8-15 digits, or a bare 10-digit number (becomes `+91...`); else `INVALID_FORMAT` |
| roleId | uuid | yes | `INVALID_FORMAT`; must exist and be active |
| permissions | string[] | no | max 100 items, each max 64 chars; the full desired effective set (stored as overrides vs role defaults); omitted means role defaults |
| temporaryPassword | string | yes | policy 8-128 chars with a letter and a digit (`TOO_WEAK`); user gets `mustChangePassword: true` |

**201 — success**

```json
{
  "success": true,
  "message": "User created successfully",
  "data": {
    "id": "uuid", "name": "Ravi Kumar", "email": "ravi@example.com", "username": "ravi", "phone": "+919876543210",
    "role": { "id": "uuid", "name": "Cashier", "experience": "operations" }, "status": "active",
    "lastActiveAt": null, "createdAt": "2026-12-11T10:00:00.000Z",
    "mustChangePassword": true,
    "createdBy": { "id": "uuid", "name": "Asha" },
    "updatedAt": "2026-12-11T10:00:00.000Z",
    "deactivatedAt": null, "deactivatedBy": null, "deactivationReason": null,
    "stats": { "transactionsRecorded": 0 },
    "permissions": ["transaction:view_own"]
  }
}
```

`data` is a `UserDetail` with `createdBy` = the caller and `deactivatedBy` null.

**401/403** — see conventions above.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "name": ["NAME_TOO_SHORT"] }, "code": "VALIDATION_FAILED" }
```

Also appears with `email`/`username: ["REQUIRED_ONE_OF_EMAIL_USERNAME"]`, `roleId: ["NOT_FOUND"]`, `roleId: ["INACTIVE"]`.

**422 — permission not allowed**

```json
{ "success": false, "message": "One or more permissions are not recognized.", "data": null, "errors": { "permissions": ["catalog:nonexistent"] }, "code": "PERMISSION_UNKNOWN" }
```

Also appears with `code: "PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE"`, same `errors.permissions` shape (offending keys).

**409 — email/username taken**

```json
{ "success": false, "message": "A user with this email already exists.", "data": null, "code": "USER_EMAIL_TAKEN" }
```

Also appears as `{ "message": "A user with this username already exists.", "code": "USER_USERNAME_TAKEN" }`. Match is case-insensitive.

**429 — rate limited**

```json
{ "success": false, "message": "Too many attempts. Please try again later.", "data": null, "code": "RATE_LIMITED" }
```

Per caller; limiter is shared with reset-password; counts every attempt; default 20 / 15 min.

### GET /api/users/{userId}

Staff detail (USR-03).

- Auth: bearer + `user:manage`.

**Path params**

| Name | Type | Constraints |
|---|---|---|
| userId | string | uuid |

**200 — success**

```json
{ "success": true, "message": "User fetched successfully", "data": { "id": "uuid", "...": "UserDetail" } }
```

**401/403** — see conventions above.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "userId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED" }
```

**404 — not found**

```json
{ "success": false, "message": "Resource not found", "data": null, "code": "RESOURCE_NOT_FOUND" }
```

### PATCH /api/users/{userId}

Edits name, contact, login credentials or role (USR-04).

- Auth: bearer + `user:manage`. Body is a strict object; unknown keys are rejected; at least one field is required.

**Path params**

| Name | Type | Constraints |
|---|---|---|
| userId | string | uuid |

**Request body**

```json
{ "name": "Ravi K", "email": "ravi@example.com", "username": null, "phone": null, "roleId": "uuid" }
```

| Field | Type | Required | Constraints |
|---|---|---|---|
| name | string | no | trimmed, 2-100 (`TOO_SHORT`/`TOO_LONG`) |
| email | string or null | no | same as create; the result must still leave email or username set |
| username | string or null | no | same as create |
| phone | string or null | no | E.164 normalisation as create; `null`/empty clears |
| roleId | uuid | no | must exist and be active; changing it deletes all the user's permission overrides and bumps `permissionsVersion` |

**200 — success**

```json
{ "success": true, "message": "User updated successfully", "data": { "id": "uuid", "...": "UserDetail" } }
```

**401/403** — see conventions above.

**422 — validation failed (path)**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "userId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED" }
```

**404 — not found**

```json
{ "success": false, "message": "Resource not found", "data": null, "code": "RESOURCE_NOT_FOUND" }
```

**422 — validation failed (body)**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "body": ["AT_LEAST_ONE_FIELD_REQUIRED"] }, "code": "VALIDATION_FAILED" }
```

Other field codes: `REQUIRED_ONE_OF_EMAIL_USERNAME`, `phone: ["INVALID_FORMAT"]`, `roleId: ["NOT_FOUND"]`, `roleId: ["INACTIVE"]`. The exact text for an unknown-key error is zod's flatten output (unverified).

**409 — conflict**

```json
{ "success": false, "message": "You cannot change your own role.", "data": null, "code": "USER_CANNOT_CHANGE_OWN_ROLE" }
```

Also appears as `{ "message": "A user with this email already exists.", "code": "USER_EMAIL_TAKEN" }`, `{ "message": "A user with this username already exists.", "code": "USER_USERNAME_TAKEN" }`, and `{ "message": "This action would leave the business without an active administrator.", "code": "USER_LAST_ADMIN" }` (role change would remove the last active holder of `user:manage`).

### POST /api/users/{userId}/deactivate

Deactivates a staff account (never deletes) and revokes all its sessions (USR-05).

- Auth: bearer + `user:manage`. Body is optional; a missing or invalid JSON body is treated as `{}`.

**Path params**

| Name | Type | Constraints |
|---|---|---|
| userId | string | uuid |

**Request body**

```json
{ "reason": "Left the company" }
```

| Field | Type | Required | Constraints |
|---|---|---|---|
| reason | string | no | trimmed, max 500 (`TOO_LONG`) |

**200 — success**

```json
{
  "success": true,
  "message": "User deactivated successfully",
  "data": {
    "id": "uuid", "...": "UserDetail",
    "status": "inactive",
    "deactivatedAt": "2026-12-11T10:00:00.000Z",
    "deactivatedBy": { "id": "uuid", "name": "Asha" },
    "deactivationReason": "Left the company"
  }
}
```

**401/403** — see conventions above.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "userId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED" }
```

Also appears with `errors: { "reason": ["TOO_LONG"] }`.

**404 — not found**

```json
{ "success": false, "message": "Resource not found", "data": null, "code": "RESOURCE_NOT_FOUND" }
```

**409 — conflict**

```json
{ "success": false, "message": "You cannot deactivate your own account.", "data": null, "code": "USER_CANNOT_DEACTIVATE_SELF" }
```

Also appears as `{ "message": "This user is already inactive.", "code": "USER_ALREADY_INACTIVE" }` and `{ "message": "This action would leave the business without an active administrator.", "code": "USER_LAST_ADMIN" }`.

### POST /api/users/{userId}/reactivate

Reactivates a deactivated account; does not restore sessions (USR-06).

- Auth: bearer + `user:manage`. No body.

**Path params**

| Name | Type | Constraints |
|---|---|---|
| userId | string | uuid |

**200 — success**

```json
{
  "success": true,
  "message": "User reactivated successfully",
  "data": {
    "id": "uuid", "...": "UserDetail",
    "status": "active",
    "deactivatedAt": null, "deactivatedBy": null, "deactivationReason": null
  }
}
```

**401/403** — see conventions above.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "userId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED" }
```

**404 — not found**

```json
{ "success": false, "message": "Resource not found", "data": null, "code": "RESOURCE_NOT_FOUND" }
```

**409 — already active**

```json
{ "success": false, "message": "This user is already active.", "data": null, "code": "USER_ALREADY_ACTIVE" }
```

**422 — role inactive**

```json
{ "success": false, "message": "This user's role is inactive. Assign an active role before reactivating.", "data": null }
```

No `errors` on this one; `code: "ROLE_INACTIVE"`.

### POST /api/users/{userId}/reset-password

Sets a temporary password for another user, forces a change at next login, and revokes their sessions (USR-07).

- Auth: bearer + `user:manage`.

**Path params**

| Name | Type | Constraints |
|---|---|---|
| userId | string | uuid |

**Request body**

```json
{ "temporaryPassword": "Temp1234" }
```

| Field | Type | Required | Constraints |
|---|---|---|---|
| temporaryPassword | string | yes | min 1 (`REQUIRED`); policy 8-128 chars, letter + digit (`TOO_WEAK`) |

**200 — success**

```json
{ "success": true, "message": "Temporary password set successfully", "data": { "mustChangePassword": true } }
```

**401/403** — see conventions above.

**429 — rate limited**

```json
{ "success": false, "message": "Too many attempts. Please try again later.", "data": null, "code": "RATE_LIMITED" }
```

Shared limiter with create-user; checked first and counted on every call.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "userId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED" }
```

Also appears with `errors: { "temporaryPassword": ["REQUIRED"] }` or `["TOO_WEAK"]`.

**404 — not found**

```json
{ "success": false, "message": "Resource not found", "data": null, "code": "RESOURCE_NOT_FOUND" }
```

**409 — use change-password instead**

```json
{ "success": false, "message": "Use the change-password endpoint to update your own password.", "data": null, "code": "USER_USE_CHANGE_PASSWORD" }
```

Returned when the target user is the caller.

### GET /api/users/{userId}/permissions

Effective permissions and how they differ from the role defaults (USR-08).

- Auth: bearer + `user:manage`.

**Path params**

| Name | Type | Constraints |
|---|---|---|
| userId | string | uuid |

**200 — success**

```json
{
  "success": true,
  "message": "Permissions fetched successfully",
  "data": {
    "role": { "id": "uuid", "name": "Cashier", "experience": "operations" },
    "effective": ["transaction:view_own", "customer:view"],
    "overrides": { "granted": ["customer:view"], "revoked": [] },
    "permissionsVersion": 2
  }
}
```

`overrides.granted` = effective keys not in the role defaults; `overrides.revoked` = role default keys not in `effective` (both sorted).

**401/403** — see conventions above.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "userId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED" }
```

**404 — not found**

```json
{ "success": false, "message": "Resource not found", "data": null, "code": "RESOURCE_NOT_FOUND" }
```

### PUT /api/users/{userId}/permissions

Replaces the user's full effective permission set with optimistic locking (USR-09).

- Auth: bearer + `user:manage`.

**Path params**

| Name | Type | Constraints |
|---|---|---|
| userId | string | uuid |

**Request body**

```json
{ "permissions": ["transaction:view_own", "customer:view"], "permissionsVersion": 2 }
```

| Field | Type | Required | Constraints |
|---|---|---|---|
| permissions | string[] | yes | max 100 items, each max 64 chars; no duplicates (`DUPLICATE_PERMISSION`); must be known keys allowed for the role's experience |
| permissionsVersion | integer | yes | must equal the user's current version (from GET) |

**200 — success**

```json
{
  "success": true,
  "message": "Permissions updated successfully",
  "data": {
    "role": { "id": "uuid", "name": "Cashier", "experience": "operations" },
    "effective": ["transaction:view_own", "customer:view"],
    "overrides": { "granted": ["customer:view"], "revoked": [] },
    "permissionsVersion": 3
  }
}
```

Same shape as GET; `permissionsVersion` is incremented by 1.

**401/403** — see conventions above.

**422 — validation failed (path/body)**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "userId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED" }
```

Also appears with `errors: { "permissions": ["DUPLICATE_PERMISSION"] }` and other body-field codes.

**404 — not found**

```json
{ "success": false, "message": "Resource not found", "data": null, "code": "RESOURCE_NOT_FOUND" }
```

**409 — version conflict**

```json
{ "success": false, "message": "Permissions were changed by someone else. Reload and try again.", "data": null, "code": "PERMISSIONS_VERSION_CONFLICT" }
```

**422 — permission not allowed**

```json
{ "success": false, "message": "One or more permissions are not recognized.", "data": null, "errors": { "permissions": ["catalog:nonexistent"] }, "code": "PERMISSION_UNKNOWN" }
```

Also appears with `code: "PERMISSION_NOT_ALLOWED_FOR_EXPERIENCE"`.

**409 — last admin**

```json
{ "success": false, "message": "This action would leave the business without an active administrator.", "data": null, "code": "USER_LAST_ADMIN" }
```

Returned when the change would remove `user:manage` from the last active holder.

## Roles

Both routes: bearer + `user:manage`; rate limited per caller (`CATALOG_READ_MAX_REQUESTS`, default 120 / 60 s, 429 `RATE_LIMITED`); every response (success and failure) includes `meta.requestId`; unexpected errors return 500 `INTERNAL_SERVER_ERROR` "Something went wrong.".

`Role` shape: `{ id, name, description (string|null), experience: "operations"|"intelligence", isSystem, status: "active"|"inactive", permissions (role default keys, sorted), userCount }`.

### GET /api/roles

Lists active system roles ordered by name (ROL-01). No query params, no pagination.

- Auth: bearer + `user:manage`.

**200 — success**

```json
{
  "success": true,
  "message": "Roles fetched successfully",
  "data": [
    { "id": "uuid", "name": "Admin", "description": "Full business access", "experience": "operations",
      "isSystem": true, "status": "active", "permissions": ["dashboard:view", "user:manage"], "userCount": 2 }
  ],
  "meta": { "requestId": "req_ab12cd34ef56" }
}
```

**401 — invalid/expired token**

```json
{ "success": false, "message": "Your session is invalid or has ended. Please log in again.", "data": null, "code": "AUTH_TOKEN_INVALID", "meta": { "requestId": "req_ab12cd34ef56" } }
```

Also appears with `code: "AUTH_TOKEN_EXPIRED"`.

**403 — forbidden**

```json
{ "success": false, "message": "You do not have permission to perform this action.", "data": null, "code": "FORBIDDEN", "meta": { "requestId": "req_ab12cd34ef56" } }
```

**429 — rate limited**

```json
{ "success": false, "message": "Too many attempts. Please try again later.", "data": null, "code": "RATE_LIMITED", "meta": { "requestId": "req_ab12cd34ef56" } }
```

**500 — internal error**

```json
{ "success": false, "message": "Something went wrong.", "data": null, "code": "INTERNAL_SERVER_ERROR", "meta": { "requestId": "req_ab12cd34ef56" } }
```

Also used (with `code: "ROLE_NOT_FOUND"` instead) if the caller has no role.

### GET /api/roles/{roleId}

Role details and default permissions (ROL-02). Unlike the list, returns any role (custom or inactive).

- Auth: bearer + `user:manage`.

**Path params**

| Name | Type | Constraints |
|---|---|---|
| roleId | string | uuid |

**200 — success**

```json
{
  "success": true,
  "message": "Role fetched successfully",
  "data": { "id": "uuid", "name": "Cashier", "description": null, "experience": "operations",
             "isSystem": false, "status": "active", "permissions": ["transaction:view_own"], "userCount": 5 },
  "meta": { "requestId": "req_ab12cd34ef56" }
}
```

**401/403/429/500** — same as the list endpoint above.

**422 — validation failed**

```json
{ "success": false, "message": "Validation failed", "data": null, "errors": { "roleId": ["INVALID_FORMAT"] }, "code": "VALIDATION_FAILED", "meta": { "requestId": "req_ab12cd34ef56" } }
```

**404 — not found**

```json
{ "success": false, "message": "Role not found.", "data": null, "code": "RESOURCE_NOT_FOUND", "meta": { "requestId": "req_ab12cd34ef56" } }
```

## Permissions

### GET /api/permissions

Permission catalog grouped by module (PRM-01). Auth, rate limit, requestId and 500 behaviour identical to Roles. No params or pagination.

- Auth: bearer + `user:manage`.

**200 — success**

```json
{
  "success": true,
  "message": "Permissions fetched successfully",
  "data": {
    "modules": [
      {
        "key": "transaction", "label": "Transactions",
        "permissions": [
          { "key": "transaction:view_own", "label": "View own transactions", "operational": true, "dependsOn": [] },
          { "key": "transaction:create", "label": "Create income / expense / refund", "operational": true,
            "dependsOn": ["transaction:view_own|transaction:view_all"] }
        ]
      }
    ]
  },
  "meta": { "requestId": "req_ab12cd34ef56" }
}
```

Module keys in order: `dashboard`, `transaction`, `customer`, `item`, `category`, `analytics`, `report`, `user` (label "Staff & Access", includes `role:*` keys), `settings`, `day_closing`, `audit`. `dependsOn` entries are required groups; `a|b` means either satisfies the dependency. `operational: false` marks intelligence-only permissions (e.g. `analytics:view`, `report:view`).

**401 — invalid/expired token**

```json
{ "success": false, "message": "Your session is invalid or has ended. Please log in again.", "data": null, "code": "AUTH_TOKEN_INVALID", "meta": { "requestId": "req_ab12cd34ef56" } }
```

Also appears with `code: "AUTH_TOKEN_EXPIRED"`.

**403 — forbidden**

```json
{ "success": false, "message": "You do not have permission to perform this action.", "data": null, "code": "FORBIDDEN", "meta": { "requestId": "req_ab12cd34ef56" } }
```

**429 — rate limited**

```json
{ "success": false, "message": "Too many attempts. Please try again later.", "data": null, "code": "RATE_LIMITED", "meta": { "requestId": "req_ab12cd34ef56" } }
```

**500 — internal error**

```json
{ "success": false, "message": "Something went wrong.", "data": null, "code": "INTERNAL_SERVER_ERROR", "meta": { "requestId": "req_ab12cd34ef56" } }
```

---
# Catalog API reference (categories, items, customers, payment methods, business, day closings)

Full envelope on every response (see Conventions in the main reference): success is
`{ "success": true, "data": { ... }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }`; list endpoints
add pagination fields to `meta`. Failure is
`{ "success": false, "error": { "code": "...", "message": "...", "details": [...] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }`.
Timestamps are ISO-8601 strings; money is a decimal string with 2 decimals (e.g. `"1250.00"`).

## Conventions shared by every endpoint below

- Auth: every route goes through `handleRoute`, so a missing/invalid/expired token is always
  **401**, and a caller lacking the required permission is always **403 `PERMISSION_DENIED`**
  (message `"You do not have permission to do this."`). Permissions listed per endpoint are "any
  of" (all routes here require exactly one key). The 401 body looks like:

  ```json
  { "success": false, "error": { "code": "AUTH_TOKEN_INVALID", "message": "Your session is invalid or has ended. Please log in again." }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
  ```

  or, for an expired access token, `"code": "AUTH_TOKEN_EXPIRED"` with message `"Your session has
  expired. Please log in again."`.
- Path ids: a malformed UUID is **422 `VALIDATION_FAILED`** (`details: [{ "field": "...", "code": "INVALID_FORMAT", "message": "..." }]`). Exception: `GET /api/day-closings/{date}` (see there).
- Body validation failure: **422 `VALIDATION_FAILED`**, with `details[]` of `{field, code, message}`. Codes: `REQUIRED`, `INVALID_FORMAT`, `TOO_SHORT`, `TOO_LONG`, `OUT_OF_RANGE`, `NOT_ALLOWED` (unknown key; all body schemas are strict). An empty PATCH body fails with message `"Provide at least one field to update."` (code `INVALID_FORMAT`, field `body`).
- Query validation failure: **400 `BAD_REQUEST`** with `details[]`. Unknown query params are ignored.
- Malformed/non-JSON request body: **400 `BAD_REQUEST`**, message `"The request body must be valid JSON."` (from `readJsonBody`).
- Statuses: `active` | `inactive` (`EntityStatus`). Status filters accept `active|inactive|all`.
- Paginated list shared params: `page` (int 1..10000, default 1), `limit` (int 1..100, default 20), `search` (trimmed 2..100 chars; blank = no search), `sortOrder` (`asc|desc`). Non-numeric/negative/out of range -> 400.
- Activate/deactivate endpoints take no body.

---

## Categories

Permission for all category and subcategory endpoints: `category:manage`.

DTO `Category`:

| Field | Type | Notes |
|---|---|---|
| id | uuid | |
| name | string | |
| kind | `"income"` \| `"expense"` | |
| sortOrder | int | |
| status | `"active"` \| `"inactive"` | |
| subcategories | `{id,name,sortOrder,status}[]` | present unless nesting is off |
| createdAt, updatedAt | string | |

### GET /api/categories

CAT-01: Management list, nested, includes inactive. Not paginated; whole set returned (hard cap 500).

- Auth: `category:manage`.
- Path params: none.

**Query params**

| Name | Type | Default | Constraints |
|---|---|---|---|
| kind | string | none | `income` \| `expense` |
| status | string | `all` | `active` \| `inactive` \| `all` |
| search | string | none | trimmed, max 60 chars (min length not enforced). Matches category name or subcategory name |
| include | string | `subcategories` | comma list; only `subcategories` allowed; empty string turns nesting off (then `subcategories` is omitted) |

No request body.

**200 — success**

```json
{
  "success": true,
  "data": [
    {
      "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab",
      "name": "Sales",
      "kind": "income",
      "sortOrder": 1,
      "status": "active",
      "subcategories": [{ "id": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba", "name": "Retail", "sortOrder": 1, "status": "active" }],
      "createdAt": "2026-01-01T10:00:00.000Z",
      "updatedAt": "2026-01-01T10:00:00.000Z"
    }
  ],
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`data` has no pagination meta — this endpoint is not paginated. If the search matches a
subcategory only, the parent is returned with only the matching subcategories; if the category
name matches, all its subcategories are returned.

**400 — bad query**

```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "...", "details": [{ "field": "kind", "code": "INVALID_FORMAT", "message": "..." }] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

**422 — too many matches**

```json
{ "success": false, "error": { "code": "CATEGORY_LIMIT_EXCEEDED", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

More than 500 categories match the filters; narrow `kind`/`status`/`search`.

### POST /api/categories

CAT-02: Create a category (always created `active`).

- Auth: `category:manage`.
- Path/query params: none.

**Request body**

```json
{ "name": "Sales", "kind": "income", "sortOrder": 5 }
```

| Field | Type | Req | Constraints |
|---|---|---|---|
| name | string | yes | trimmed, 2..60 |
| kind | string | yes | `income` \| `expense` |
| sortOrder | int | no | 0..2147483647; default = current max for that kind + 1 |

**201 — success**

```json
{
  "success": true,
  "data": {
    "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales", "kind": "income", "sortOrder": 5,
    "status": "active", "subcategories": [],
    "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-01-01T10:00:00.000Z"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed**

```json
{ "success": false, "error": { "code": "VALIDATION_FAILED", "message": "...", "details": [{ "field": "name", "code": "TOO_SHORT", "message": "..." }] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

**409 — name already used (case-insensitive, unique per kind)**

```json
{ "success": false, "error": { "code": "CATEGORY_NAME_TAKEN", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

### GET /api/categories/{categoryId}

CAT-03: Category detail with usage counts.

- Auth: `category:manage`.
- Path params: `categoryId` (uuid).

**200 — success**

```json
{
  "success": true,
  "data": {
    "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales", "kind": "income", "sortOrder": 1, "status": "active",
    "subcategories": [{ "id": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba", "name": "Retail", "sortOrder": 1, "status": "active" }],
    "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-01-01T10:00:00.000Z",
    "usage": { "transactionCount": 12, "itemCount": 3, "activeSubcategoryCount": 1, "lastUsedAt": "2026-03-01T09:00:00.000Z" }
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`usage.lastUsedAt` is `null` when the category was never used.

**422 — malformed id** (see shared conventions above).

**404 — not found**

```json
{ "success": false, "error": { "code": "CATEGORY_NOT_FOUND", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

### PATCH /api/categories/{categoryId}

CAT-04: Rename, reorder, or change kind (kind only while unreferenced).

- Auth: `category:manage`.
- Path params: `categoryId` (uuid).

**Request body** (at least one field)

```json
{ "name": "Services", "kind": "income", "sortOrder": 2 }
```

| Field | Type | Req | Constraints |
|---|---|---|---|
| name | string | no | trimmed 2..60 |
| kind | string | no | `income` \| `expense` |
| sortOrder | int | no | 0..2147483647 |

**200 — success**

```json
{
  "success": true,
  "data": {
    "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Services", "kind": "income", "sortOrder": 2, "status": "active",
    "subcategories": [{ "id": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba", "name": "Retail", "sortOrder": 1, "status": "active" }],
    "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed** / malformed id (see shared conventions).

**404 — not found**: `CATEGORY_NOT_FOUND`.

**409 — name already used**

```json
{ "success": false, "error": { "code": "CATEGORY_NAME_TAKEN", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

Checked against the target kind+name.

**409 — kind locked**

```json
{ "success": false, "error": { "code": "CATEGORY_KIND_LOCKED", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

Returned when transactions or items already reference the category and the request tries to
change `kind`.

### POST /api/categories/{categoryId}/deactivate

CAT-05: Deactivate a category (subcategory statuses are untouched).

- Auth: `category:manage`.
- Path params: `categoryId`. No request body.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales", "kind": "income", "sortOrder": 1, "status": "inactive", "subcategories": [], "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `CATEGORY_NOT_FOUND`.**

**409 — already inactive**

```json
{ "success": false, "error": { "code": "CATEGORY_ALREADY_INACTIVE", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

### POST /api/categories/{categoryId}/reactivate

CAT-06: Reactivate a category.

- Auth: `category:manage`.
- Path params: `categoryId`. No request body.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales", "kind": "income", "sortOrder": 1, "status": "active", "subcategories": [], "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `CATEGORY_NOT_FOUND`.**

**409 — already active**

```json
{ "success": false, "error": { "code": "CATEGORY_ALREADY_ACTIVE", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

**409 — name taken**

```json
{ "success": false, "error": { "code": "CATEGORY_NAME_TAKEN", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

Another active category already holds the same kind+name.

### POST /api/categories/{categoryId}/subcategories

SUB-01: Create a subcategory under an active category (`categoryId` only from the path).

- Auth: `category:manage`.
- Path params: `categoryId` (uuid).

**Request body**

```json
{ "name": "Retail", "sortOrder": 1 }
```

| Field | Type | Req | Constraints |
|---|---|---|---|
| name | string | yes | trimmed 2..60 |
| sortOrder | int | no | 0..2147483647; default = max in the category + 1 |

**201 — success**

```json
{
  "success": true,
  "data": { "id": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba", "categoryId": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Retail", "sortOrder": 1, "status": "active", "createdAt": "2026-03-01T09:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed** / malformed id.

**404 — parent category not found**: `CATEGORY_NOT_FOUND`.

**409 — parent inactive**

```json
{ "success": false, "error": { "code": "CATEGORY_INACTIVE", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

**409 — name taken (case-insensitive within the category)**

```json
{ "success": false, "error": { "code": "SUBCATEGORY_NAME_TAKEN", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

---

## Subcategories

Permission for all: `category:manage`. Response DTO `Subcategory` as shown under SUB-01
(`id, categoryId, name, sortOrder, status, createdAt, updatedAt`). There is no GET or list route
for subcategories; they are read through the category endpoints.

### PATCH /api/subcategories/{subcategoryId}

SUB-02: Rename or reorder (the parent cannot change).

- Auth: `category:manage`.
- Path params: `subcategoryId` (uuid).

**Request body** (at least one field)

```json
{ "name": "Wholesale", "sortOrder": 3 }
```

| Field | Type | Req | Constraints |
|---|---|---|---|
| name | string | no | trimmed 2..60 |
| sortOrder | int | no | 0..2147483647 |

A `categoryId` key in the body is rejected as `NOT_ALLOWED` — the parent is immutable here.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba", "categoryId": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Wholesale", "sortOrder": 3, "status": "active", "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed** (includes the `categoryId` → `NOT_ALLOWED` case) / malformed id.

**404 — `SUBCATEGORY_NOT_FOUND`.**

**409 — name taken**

```json
{ "success": false, "error": { "code": "SUBCATEGORY_NAME_TAKEN", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

### POST /api/subcategories/{subcategoryId}/deactivate

SUB-03: Deactivate a subcategory.

- Auth: `category:manage`.
- Path params: `subcategoryId`. No request body.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba", "categoryId": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Retail", "sortOrder": 1, "status": "inactive", "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `SUBCATEGORY_NOT_FOUND`.**

**409 — already inactive**

```json
{ "success": false, "error": { "code": "SUBCATEGORY_ALREADY_INACTIVE", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

### POST /api/subcategories/{subcategoryId}/reactivate

SUB-04: Reactivate a subcategory (needs an active parent and a free name).

- Auth: `category:manage`.
- Path params: `subcategoryId`. No request body.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba", "categoryId": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Retail", "sortOrder": 1, "status": "active", "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `SUBCATEGORY_NOT_FOUND`.**

**409 — already active**: `SUBCATEGORY_ALREADY_ACTIVE`.

**409 — parent inactive or missing**

```json
{ "success": false, "error": { "code": "CATEGORY_INACTIVE", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

**409 — name taken**: `SUBCATEGORY_NAME_TAKEN`.

---

## Items

Permissions: `item:view` (read), `item:manage` (write).

DTO `Item`:

| Field | Type | Notes |
|---|---|---|
| id | uuid | |
| name | string | |
| itemType | `"product"` \| `"service"` | |
| category | `{id,name}` \| null | |
| subcategory | `{id,name}` \| null | |
| defaultPrice | string | decimal string, 2 decimals |
| status | `"active"` \| `"inactive"` | |
| createdAt, updatedAt | string | |

`standardCost` is intentionally not exposed.

### GET /api/items

ITM-01: Paginated catalog list / item picker (active items by default).

- Auth: `item:view`.

**Query params**

| Name | Type | Default | Constraints |
|---|---|---|---|
| page | int | 1 | 1..10000 |
| limit | int | 20 | 1..100 |
| search | string | none | 2..100 chars; matches item `name` only |
| itemType | string | none | `product` \| `service` |
| categoryId | uuid | none | |
| subcategoryId | uuid | none | |
| status | string | `active` | `active` \| `inactive` \| `all` |
| sortBy | string | `name` | `name` \| `defaultPrice` \| `createdAt` |
| sortOrder | string | `asc` | `asc` \| `desc` |

**200 — success**

```json
{
  "success": true,
  "data": [
    {
      "id": "2d3e4f5a-cccc-4ddd-8eee-1122334455aa", "name": "Business cards", "itemType": "product",
      "category": { "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales" }, "subcategory": null,
      "defaultPrice": "250.00", "status": "active",
      "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-01-01T10:00:00.000Z"
    }
  ],
  "meta": {
    "requestId": "req_1a2b3c4d5e6f", "page": 1, "limit": 20, "total": 48, "totalPages": 3,
    "hasNextPage": true, "sortBy": "name", "sortOrder": "asc",
    "appliedFilters": { "status": "active", "itemType": null, "categoryId": null, "subcategoryId": null, "search": null }
  }
}
```

`meta.appliedFilters` always includes `status`, `itemType`, `categoryId`, `subcategoryId`,
`search`, with `null` for any that were not set.

**400 — bad query** (see shared conventions).

### POST /api/items

ITM-02: Create a product or service (always active).

- Auth: `item:manage`.

**Request body**

```json
{ "name": "Business cards", "itemType": "product", "categoryId": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "subcategoryId": null, "defaultPrice": "250.00" }
```

| Field | Type | Req | Constraints |
|---|---|---|---|
| name | string | yes | trimmed 2..100 |
| itemType | string | yes | `product` \| `service` |
| categoryId | uuid | yes | must be an active **income** category |
| subcategoryId | uuid \| null | no | must belong to `categoryId` and be active |
| defaultPrice | string | yes | non-negative decimal string, max 12 integer digits, max 2 decimals |

**201 — success**

```json
{
  "success": true,
  "data": {
    "id": "2d3e4f5a-cccc-4ddd-8eee-1122334455aa", "name": "Business cards", "itemType": "product",
    "category": { "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales" }, "subcategory": null,
    "defaultPrice": "250.00", "status": "active",
    "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-01-01T10:00:00.000Z"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed.**

**409 — name already used (case-insensitive, global)**: `ITEM_NAME_TAKEN`.

**404 — `CATEGORY_NOT_FOUND`.** **409 — `CATEGORY_INACTIVE`.** **422 — `CATEGORY_KIND_MISMATCH`** (category is not `income`).

**404 — `SUBCATEGORY_NOT_FOUND`.** **422 — `SUBCATEGORY_CATEGORY_MISMATCH`.** **409 — `SUBCATEGORY_INACTIVE`.**

```json
{ "success": false, "error": { "code": "CATEGORY_KIND_MISMATCH", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

(all the above errors share this `{ success:false, error:{ code, message, details }, meta }` shape).

### GET /api/items/{itemId}

ITM-03: Item detail (inactive items stay readable).

- Auth: `item:view`.
- Path params: `itemId` (uuid).

**200 — success**

```json
{
  "success": true,
  "data": {
    "id": "2d3e4f5a-cccc-4ddd-8eee-1122334455aa", "name": "Business cards", "itemType": "product",
    "category": { "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales" }, "subcategory": null,
    "defaultPrice": "250.00", "status": "active",
    "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-01-01T10:00:00.000Z"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `ITEM_NOT_FOUND`.**

### PATCH /api/items/{itemId}

ITM-04: Edit an active item (an inactive one must be reactivated first). Existing transactions
keep their own snapshots of the item, so this never rewrites history.

- Auth: `item:manage`.
- Path params: `itemId`.

**Request body** (at least one field)

```json
{ "name": "Premium cards", "defaultPrice": "300.00", "categoryId": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "subcategoryId": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba" }
```

| Field | Type | Constraints |
|---|---|---|
| name | string | 2..100 |
| itemType | string | `product` \| `service` |
| categoryId | uuid | validated only when it actually changes (active income category) |
| subcategoryId | uuid \| null | `null` clears it; validated when it or the category changes |
| defaultPrice | string | as in create |

Changing `categoryId` while the item has a subcategory and the body omits `subcategoryId` fails
with `SUBCATEGORY_CATEGORY_MISMATCH`. A no-op update returns the item without writing.

**200 — success**

```json
{
  "success": true,
  "data": {
    "id": "2d3e4f5a-cccc-4ddd-8eee-1122334455aa", "name": "Premium cards", "itemType": "product",
    "category": { "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales" },
    "subcategory": { "id": "1c2d3e4f-bbbb-4ccc-8ddd-0987654321ba", "name": "Retail" },
    "defaultPrice": "300.00", "status": "active",
    "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed.** **404 — `ITEM_NOT_FOUND`.** **409 — `ITEM_INACTIVE`.** **409 — `ITEM_NAME_TAKEN`.**

Plus the category/subcategory errors listed under POST /api/items: 404 `CATEGORY_NOT_FOUND`, 409
`CATEGORY_INACTIVE`, 422 `CATEGORY_KIND_MISMATCH`, 404 `SUBCATEGORY_NOT_FOUND`, 422
`SUBCATEGORY_CATEGORY_MISMATCH`, 409 `SUBCATEGORY_INACTIVE`.

### POST /api/items/{itemId}/deactivate

ITM-05: Deactivate an item (never deleted).

- Auth: `item:manage`.
- Path params: `itemId`. No request body.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "2d3e4f5a-cccc-4ddd-8eee-1122334455aa", "name": "Business cards", "itemType": "product", "category": { "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales" }, "subcategory": null, "defaultPrice": "250.00", "status": "inactive", "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `ITEM_NOT_FOUND`.**

**409 — already inactive**: `ITEM_ALREADY_INACTIVE`.

### POST /api/items/{itemId}/reactivate

ITM-06: Reactivate an item.

- Auth: `item:manage`.
- Path params: `itemId`. No request body.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "2d3e4f5a-cccc-4ddd-8eee-1122334455aa", "name": "Business cards", "itemType": "product", "category": { "id": "0b0f1a2b-aaaa-4bbb-8ccc-1234567890ab", "name": "Sales" }, "subcategory": null, "defaultPrice": "250.00", "status": "active", "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-03-01T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `ITEM_NOT_FOUND`.** **409 — `ITEM_ALREADY_ACTIVE`.**

Because the item's category/subcategory are re-validated on reactivate, the same set of category
errors as create can also occur: 404 `CATEGORY_NOT_FOUND`, 409 `CATEGORY_INACTIVE`, 422
`CATEGORY_KIND_MISMATCH`, 404 `SUBCATEGORY_NOT_FOUND`, 422 `SUBCATEGORY_CATEGORY_MISMATCH`, 409
`SUBCATEGORY_INACTIVE`, plus 409 `ITEM_NAME_TAKEN`.

---

## Customers

Permissions: `customer:view`, `customer:create`, `customer:edit`, `customer:deactivate` (used for
both deactivate and reactivate).

Stats visibility: `stats` and `firstPurchaseAt` are **omitted** (not zeroed) unless the caller also
holds `transaction:view_all`. Without it, `sortBy` for a statistic silently falls back to `name`,
and `meta.sortBy` reports `name`.

DTO `CustomerListItem`:

| Field | Type | Notes |
|---|---|---|
| id | uuid | |
| name | string | |
| phone | string \| null | E.164 |
| email | string \| null | lowercase |
| status | `"active"` \| `"inactive"` | |
| stats | object | optional, see above |
| stats.totalPurchases | string | decimal string |
| stats.transactionCount | int | |
| stats.lastPurchaseAt | string \| null | ISO in the business timezone |
| stats.outstandingAmount | null | always null (Phase 1) |

DTO `CustomerDetail` = `CustomerListItem` plus `notes` (string\|null), `createdAt`, `updatedAt`,
`createdBy` (`{id,name}` \| null), and `firstPurchaseAt` (string\|null, only when stats are
visible).

### GET /api/customers

CUS-01: Paginated customer list / customer search.

- Auth: `customer:view`.

**Query params**

| Name | Type | Default | Constraints |
|---|---|---|---|
| page | int | 1 | 1..10000 |
| limit | int | 20 | 1..100 |
| search | string | none | 2..100 chars; matches `name` (substring) and `email` (substring), both case-insensitive, plus `phone` as a digits-only substring (the search text is stripped to digits and ignored for phone matching unless at least a minimum number of digits remain) |
| status | string | `active` | `active` \| `inactive` \| `all` |
| sortBy | string | `name` | `name` \| `totalPurchases` \| `transactionCount` \| `lastPurchaseAt` |
| sortOrder | string | `asc` | `asc` \| `desc` |

**200 — success**

```json
{
  "success": true,
  "data": [
    {
      "id": "3e4f5a6b-dddd-4eee-8fff-2233445566bb", "name": "Asha Traders", "phone": "+919876543210",
      "email": "asha@example.com", "status": "active",
      "stats": { "totalPurchases": "15400.00", "transactionCount": 7, "lastPurchaseAt": "2026-03-02T11:15:00+05:30", "outstandingAmount": null }
    }
  ],
  "meta": {
    "requestId": "req_1a2b3c4d5e6f", "page": 1, "limit": 20, "total": 56, "totalPages": 3,
    "hasNextPage": true, "sortBy": "name", "sortOrder": "asc",
    "appliedFilters": { "status": "active", "search": null }
  }
}
```

**400 — bad query.**

### POST /api/customers

CUS-02: Create / quick-add a customer (always active).

- Auth: `customer:create`.

**Request body**

```json
{ "name": "Asha Traders", "phone": "9876543210", "email": "asha@example.com", "notes": "Prefers UPI" }
```

| Field | Type | Req | Constraints |
|---|---|---|---|
| name | string | yes | trimmed 2..100 |
| phone | string \| null | no | max 40 raw chars; normalized to E.164 (10 digits assumed India); blank = null; invalid -> 422 |
| email | string \| null | no | valid email, lowercased, max 160; blank = null |
| notes | string \| null | no | trimmed, max 500; blank = null |

**201 — success**

```json
{
  "success": true,
  "data": {
    "id": "3e4f5a6b-dddd-4eee-8fff-2233445566bb", "name": "Asha Traders", "phone": "+919876543210",
    "email": "asha@example.com", "notes": "Prefers UPI", "status": "active",
    "createdAt": "2026-01-05T10:00:00.000Z", "updatedAt": "2026-01-05T10:00:00.000Z"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

No `stats` on create.

**422 — validation failed.**

**409 — phone already in use**

```json
{
  "success": false,
  "error": { "code": "CUSTOMER_PHONE_TAKEN", "message": "...", "details": { "existingCustomerId": "3e4f5a6b-dddd-4eee-8fff-2233445566bb" } },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Note: here `error.details` is an object (`{ existingCustomerId }`), not the usual array.

### GET /api/customers/{customerId}

CUS-03: Customer detail header (inactive customers stay readable). History is via
`GET /transactions?customerId=`.

- Auth: `customer:view`.
- Path params: `customerId` (uuid).

**200 — success**

```json
{
  "success": true,
  "data": {
    "id": "3e4f5a6b-dddd-4eee-8fff-2233445566bb", "name": "Asha Traders", "phone": "+919876543210",
    "email": null, "status": "active",
    "stats": { "totalPurchases": "15400.00", "transactionCount": 7, "lastPurchaseAt": "2026-03-02T11:15:00+05:30", "outstandingAmount": null },
    "notes": null, "createdAt": "2026-01-05T10:00:00.000Z", "updatedAt": "2026-01-05T10:00:00.000Z",
    "createdBy": { "id": "4f5a6b7c-eeee-4fff-8aaa-3344556677cc", "name": "Owner" },
    "firstPurchaseAt": "2026-01-05T10:00:00+05:30"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `CUSTOMER_NOT_FOUND`.**

### PATCH /api/customers/{customerId}

CUS-04: Edit a customer (status is not editable here).

- Auth: `customer:edit`.
- Path params: `customerId`.

**Request body** (at least one field; same field rules as create, all optional; `null`/blank
clears phone, email, notes)

```json
{ "name": "Asha Trading Co", "phone": null }
```

**200 — success**

```json
{
  "success": true,
  "data": {
    "id": "3e4f5a6b-dddd-4eee-8fff-2233445566bb", "name": "Asha Trading Co", "phone": null,
    "email": "asha@example.com", "status": "active",
    "stats": { "totalPurchases": "15400.00", "transactionCount": 7, "lastPurchaseAt": "2026-03-02T11:15:00+05:30", "outstandingAmount": null },
    "notes": null, "createdAt": "2026-01-05T10:00:00.000Z", "updatedAt": "2026-03-02T11:15:00.000Z",
    "createdBy": { "id": "4f5a6b7c-eeee-4fff-8aaa-3344556677cc", "name": "Owner" },
    "firstPurchaseAt": "2026-01-05T10:00:00+05:30"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed.** **404 — `CUSTOMER_NOT_FOUND`.**

**409 — phone taken** (`error.details: { existingCustomerId }`, same shape as CUS-02).

### POST /api/customers/{customerId}/deactivate

CUS-05: Deactivate (never deleted).

- Auth: `customer:deactivate`.
- Path params: `customerId`. No request body.

**200 — success**: `CustomerDetail` with `status: "inactive"` (same shape as CUS-03).

**422 — malformed id.** **404 — `CUSTOMER_NOT_FOUND`.**

**409 — already inactive**: `CUSTOMER_ALREADY_INACTIVE`.

### POST /api/customers/{customerId}/reactivate

CUS-06: Reactivate.

- Auth: `customer:deactivate`.
- Path params: `customerId`. No request body.

**200 — success**: `CustomerDetail` with `status: "active"`.

**422 — malformed id.** **404 — `CUSTOMER_NOT_FOUND`.** **409 — `CUSTOMER_ALREADY_ACTIVE`.**

**409 — phone conflict**

```json
{ "success": false, "error": { "code": "CUSTOMER_PHONE_TAKEN", "message": "...", "details": { "existingCustomerId": "..." } }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

Another customer now holds the phone number this one had.

---

## Payment methods

Permission for all: `settings:manage`.

DTO `PaymentMethod`:

| Field | Type | Notes |
|---|---|---|
| id | uuid | |
| name | string | |
| code | string | immutable |
| description | string \| null | |
| sortOrder | int | |
| isActive | boolean | (no `status` field) |
| usageCount | int | usage count; create returns 0 |
| createdAt, updatedAt | string | |

### GET /api/payment-methods

PAY-01: Management list (active and inactive, with usage counts), paginated.

- Auth: `settings:manage`.

**Query params**

| Name | Type | Default | Constraints |
|---|---|---|---|
| page | int | 1 | 1..10000 |
| limit | int | 20 | 1..100 |
| search | string | none | 2..100 chars; matches `name` or `code` (ILIKE, case-insensitive) |
| status | string | `all` | `active` \| `inactive` \| `all` |
| sortBy | string | `sortOrder` | `sortOrder` \| `name` \| `createdAt` |
| sortOrder | string | `asc` | `asc` \| `desc` |

**200 — success**

```json
{
  "success": true,
  "data": [
    { "id": "5a6b7c8d-ffff-4aaa-8bbb-4455667788dd", "name": "Cash", "code": "cash", "description": null, "sortOrder": 0, "isActive": true, "usageCount": 42, "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-01-01T10:00:00.000Z" }
  ],
  "meta": {
    "requestId": "req_1a2b3c4d5e6f", "page": 1, "limit": 20, "total": 5, "totalPages": 1,
    "hasNextPage": false, "sortBy": "sortOrder", "sortOrder": "asc",
    "appliedFilters": { "status": "all", "search": null }
  }
}
```

**400 — bad query.**

### POST /api/payment-methods

PAY-02: Create (always active).

- Auth: `settings:manage`.

**Request body**

```json
{ "name": "UPI", "code": "upi", "description": "Any UPI app", "sortOrder": 2 }
```

| Field | Type | Req | Constraints |
|---|---|---|---|
| name | string | yes | trimmed 2..60 |
| code | string | yes | 2..50, `^[a-z0-9_]+$`; not trimmed or normalized; **cannot be changed later** |
| description | string | no | trimmed, max 255; empty string stored as null |
| sortOrder | int | no | 0..2147483647; default 0 |

**201 — success**

```json
{
  "success": true,
  "data": { "id": "6b7c8d9e-aaaa-4bbb-8ccc-5566778899ee", "name": "UPI", "code": "upi", "description": "Any UPI app", "sortOrder": 2, "isActive": true, "usageCount": 0, "createdAt": "2026-03-02T11:15:00.000Z", "updatedAt": "2026-03-02T11:15:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed.**

**409 — duplicate code**: `DUPLICATE_PAYMENT_METHOD_CODE`.

**409 — duplicate name (case-insensitive)**: `DUPLICATE_PAYMENT_METHOD_NAME`.

### PATCH /api/payment-methods/{paymentMethodId}

PAY-03: Rename, re-describe, reorder. `code` and status are not editable (`code` is rejected as
`NOT_ALLOWED`).

- Auth: `settings:manage`.
- Path params: `paymentMethodId` (uuid).

**Request body** (at least one field)

```json
{ "name": "UPI / QR", "description": null, "sortOrder": 3 }
```

| Field | Type | Constraints |
|---|---|---|
| name | string | trimmed 2..60 |
| description | string \| null | max 255; empty string or null clears |
| sortOrder | int | 0..2147483647 |

**200 — success**

```json
{
  "success": true,
  "data": { "id": "6b7c8d9e-aaaa-4bbb-8ccc-5566778899ee", "name": "UPI / QR", "code": "upi", "description": null, "sortOrder": 3, "isActive": true, "usageCount": 12, "createdAt": "2026-03-02T11:15:00.000Z", "updatedAt": "2026-03-03T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed** (includes `code` → `NOT_ALLOWED`).

**404 — not found**

```json
{ "success": false, "error": { "code": "RESOURCE_NOT_FOUND", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

**409 — duplicate name**: `DUPLICATE_PAYMENT_METHOD_NAME`.

### POST /api/payment-methods/{paymentMethodId}/deactivate

PAY-04: Deactivate (history keeps it; new transactions refuse it).

- Auth: `settings:manage`.
- Path params: `paymentMethodId`. No request body.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "6b7c8d9e-aaaa-4bbb-8ccc-5566778899ee", "isActive": false, "deactivatedAt": "2026-03-02T11:15:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `RESOURCE_NOT_FOUND`.** **409 — `PAYMENT_METHOD_ALREADY_INACTIVE`.**

### POST /api/payment-methods/{paymentMethodId}/reactivate

PAY-05: Reactivate the same row.

- Auth: `settings:manage`.
- Path params: `paymentMethodId`. No request body.

**200 — success**

```json
{
  "success": true,
  "data": { "id": "6b7c8d9e-aaaa-4bbb-8ccc-5566778899ee", "isActive": true, "reactivatedAt": "2026-03-02T11:15:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — malformed id.** **404 — `RESOURCE_NOT_FOUND`.** **409 — `PAYMENT_METHOD_ALREADY_ACTIVE`.**

---

## Business

Singleton business profile (one database per business; no id in any request). Permission for all:
`settings:manage`.

### GET /api/business

BIZ-01: Read the business profile.

- Auth: `settings:manage`.
- Path/query params: none.

**200 — success**

```json
{
  "success": true,
  "data": {
    "id": "7c8d9e0f-bbbb-4ccc-8ddd-6677889900ff", "name": "Gled Prints", "businessType": "printing",
    "currency": "INR", "timezone": "Asia/Kolkata", "setupCompleted": true, "logoUrl": null,
    "createdAt": "2026-01-01T10:00:00.000Z", "updatedAt": "2026-01-01T10:00:00.000Z"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**500 — singleton row missing**

```json
{ "success": false, "error": { "code": "BUSINESS_SETTINGS_MISSING", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

Server misconfiguration (the one business-settings row does not exist).

### PATCH /api/business

BIZ-02: Partial update of the profile.

- Auth: `settings:manage`.

**Request body** (at least one field)

```json
{ "name": "Gled Prints", "businessType": "printing", "currency": "INR", "timezone": "Asia/Kolkata" }
```

| Field | Type | Constraints |
|---|---|---|
| name | string | trimmed 2..150 |
| businessType | string | trimmed 2..50, `^[a-z][a-z0-9_]*$` |
| currency | string | 3 uppercase letters, must be a currency known to the runtime's ICU (`Intl.supportedValuesOf('currency')`) |
| timezone | string | max 100; `UTC` or canonical `Area/City` IANA name (e.g. `Asia/Kolkata`); lowercase or abbreviations like `EST` are rejected |

A no-op update returns the current values without writing.

**200 — success** (subset; no `logoUrl`/`createdAt`)

```json
{
  "success": true,
  "data": { "id": "7c8d9e0f-bbbb-4ccc-8ddd-6677889900ff", "name": "Gled Prints", "businessType": "printing", "currency": "INR", "timezone": "Asia/Kolkata", "setupCompleted": true, "updatedAt": "2026-03-02T11:15:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed.** **500 — `BUSINESS_SETTINGS_MISSING`.**

### POST /api/business/setup

BIZ-03: One-time first configuration (marks `setupCompleted`).

- Auth: `settings:manage`.
- Request body: all four fields required, same rules as `PATCH /api/business`.

```json
{ "name": "Gled Prints", "businessType": "printing", "currency": "INR", "timezone": "Asia/Kolkata" }
```

**200 — success**

```json
{
  "success": true,
  "data": {
    "setupCompleted": true,
    "business": { "name": "Gled Prints", "businessType": "printing", "currency": "INR", "timezone": "Asia/Kolkata" }
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

The route calls `success(...)` without an explicit status override, which defaults to 200; this
was not re-verified against a live response.

**422 — validation failed.**

**409 — already set up**

```json
{ "success": false, "error": { "code": "BUSINESS_ALREADY_SETUP", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

**500 — `BUSINESS_SETTINGS_MISSING`.**

---

## Day closings

Permissions: `day_closing:view` (read), `day_closing:manage` (close a day). Key names are marked
"proposed" in code. Dates are `YYYY-MM-DD` real calendar dates in the business timezone.

Shared shapes:

- `methodTotal` = `{ paymentMethodId, paymentMethod, expectedAmount }` (`expectedAmount` decimal string), sorted by method name.
- `closedBy` = `{ id, name }` \| null. `closedAt` is an ISO string in the closing's stored business timezone.

### GET /api/day-closings

DAY-01: Past closings (stored snapshots), paginated.

- Auth: `day_closing:view`.

**Query params**

| Name | Type | Default | Constraints |
|---|---|---|---|
| page | int | 1 | 1..10000 |
| limit | int | 20 | 1..100 |
| dateFrom | string | none | real `YYYY-MM-DD` |
| dateTo | string | none | real `YYYY-MM-DD`; `dateFrom` must not be after it (`OUT_OF_RANGE`) |
| sortBy | string | `closingDate` | `closingDate` \| `closedAt` |
| sortOrder | string | `desc` | `asc` \| `desc` |

**200 — success** (array of compact closings)

```json
{
  "success": true,
  "data": [
    {
      "id": "8d9e0f1a-cccc-4ddd-8eee-7788990011aa", "closingDate": "2026-03-01", "status": "closed",
      "expectedCash": "5200.00", "actualCash": "5150.00", "cashVariance": "-50.00", "varianceReason": "Change given short",
      "expectedTotal": "9800.00",
      "expectedByPaymentMethod": [{ "paymentMethodId": "5a6b7c8d-ffff-4aaa-8bbb-4455667788dd", "paymentMethod": "Cash", "expectedAmount": "5200.00" }],
      "closedBy": { "id": "4f5a6b7c-eeee-4fff-8aaa-3344556677cc", "name": "Owner" }, "closedAt": "2026-03-01T21:30:00+05:30"
    }
  ],
  "meta": {
    "requestId": "req_1a2b3c4d5e6f", "page": 1, "limit": 20, "total": 30, "totalPages": 2,
    "hasNextPage": true, "sortBy": "closingDate", "sortOrder": "desc",
    "appliedFilters": { "dateFrom": null, "dateTo": null }
  }
}
```

**400 — bad query.**

### GET /api/day-closings/{date}

DAY-02: Preview an open day (nothing is written) or return the stored closing snapshot.

- Auth: `day_closing:view`.
- Path params: `date` (`YYYY-MM-DD`, real calendar date, not in the future in the business timezone).

**200 — success, closed day** (`isClosed: true`, with `id`, `closedBy`, `closedAt`)

```json
{
  "success": true,
  "data": {
    "id": "8d9e0f1a-cccc-4ddd-8eee-7788990011aa", "closingDate": "2026-03-01", "status": "closed", "isClosed": true,
    "currency": "INR", "timezone": "Asia/Kolkata",
    "expectedByPaymentMethod": [{ "paymentMethodId": "5a6b7c8d-ffff-4aaa-8bbb-4455667788dd", "paymentMethod": "Cash", "expectedAmount": "5200.00" }],
    "expectedTotal": "9800.00",
    "cashReconciliation": { "expectedCash": "5200.00", "actualCash": "5150.00", "variance": "-50.00", "varianceReason": "Change given short" },
    "closedBy": { "id": "4f5a6b7c-eeee-4fff-8aaa-3344556677cc", "name": "Owner" }, "closedAt": "2026-03-01T21:30:00+05:30"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**200 — success, open day** (`id`, `closedBy`, `closedAt` absent; reconciliation nulls except `expectedCash`)

```json
{
  "success": true,
  "data": {
    "closingDate": "2026-03-02", "status": "open", "isClosed": false, "currency": "INR", "timezone": "Asia/Kolkata",
    "expectedByPaymentMethod": [{ "paymentMethodId": "5a6b7c8d-ffff-4aaa-8bbb-4455667788dd", "paymentMethod": "Cash", "expectedAmount": "1200.00" }],
    "expectedTotal": "1200.00",
    "cashReconciliation": { "expectedCash": "1200.00", "actualCash": null, "variance": null, "varianceReason": null }
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Expected cash is the amount of the payment method whose code is `cash` (name `cash` as fallback),
else `0.00`. Expected amounts = income minus refunds, non-cancelled, over the business day.

**400 — invalid or future date**

```json
{ "success": false, "error": { "code": "INVALID_DATE", "message": "...", "details": [] }, "meta": { "requestId": "req_1a2b3c4d5e6f" } }
```

Note this is **400**, not 422, unlike other path-param validation in this section. There is no
404 — an unclosed past day returns the open preview instead.

### POST /api/day-closings

DAY-03: Close a business day with the counted cash. Closed days are immutable — later transaction
writes on that day are refused by the transaction module with 409 `DAY_CLOSED`.

- Auth: `day_closing:manage`.

**Request body**

```json
{ "closingDate": "2026-03-01", "actualCash": "5150.00", "varianceReason": "Change given short" }
```

| Field | Type | Req | Constraints |
|---|---|---|---|
| closingDate | string | yes | real `YYYY-MM-DD`, not in the future (business timezone) |
| actualCash | string | yes | non-negative decimal string, max 2 decimals |
| varianceReason | string | conditional | max 1000 chars (trimmed); required when `actualCash` differs from the server-computed expected cash; stored as null when variance is 0 |

Unknown keys (e.g. `expectedCash`, `variance`) are rejected (`NOT_ALLOWED`) — the server computes
them.

**201 — success** (the closed-day object from DAY-02)

```json
{
  "success": true,
  "data": {
    "id": "8d9e0f1a-cccc-4ddd-8eee-7788990011aa", "closingDate": "2026-03-01", "status": "closed", "isClosed": true,
    "currency": "INR", "timezone": "Asia/Kolkata",
    "expectedByPaymentMethod": [{ "paymentMethodId": "5a6b7c8d-ffff-4aaa-8bbb-4455667788dd", "paymentMethod": "Cash", "expectedAmount": "5200.00" }],
    "expectedTotal": "9800.00",
    "cashReconciliation": { "expectedCash": "5200.00", "actualCash": "5150.00", "variance": "-50.00", "varianceReason": "Change given short" },
    "closedBy": { "id": "4f5a6b7c-eeee-4fff-8aaa-3344556677cc", "name": "Owner" }, "closedAt": "2026-03-01T21:30:00+05:30"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed** (schema; a future `closingDate` uses code `IN_FUTURE` instead of the
usual `INVALID_FORMAT`/`REQUIRED`).

**422 — variance reason required**

```json
{
  "success": false,
  "error": { "code": "VARIANCE_REASON_REQUIRED", "message": "...", "details": [{ "field": "varianceReason", "code": "REQUIRED", "message": "..." }] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — day already closed**: `DAY_ALREADY_CLOSED`.

**409 — concurrent close lost the race**: `DAY_CLOSING_CONFLICT`.

---

## Not fully documented / unverified

- `GET /api/items`, `GET /api/payment-methods` and `GET /api/customers` search-matching fields are
  now confirmed by reading the repositories (see each endpoint above); the fields matched are as
  stated there.
- Auth failure codes (401) and `readJsonBody` behaviour for malformed JSON are now confirmed (see
  "Conventions shared by every endpoint below") by reading `require-auth.ts` and `http.ts`.
- `POST /api/business/setup` returns the default status of `success()` (not given explicitly in
  the route); assumed 200, not re-verified against a live response.
- Example uuids/timestamps are illustrative.

---
## Transactions

Source: `src/app/api/transactions/**`, `src/lib/transactions/**`. All routes require
`Authorization: Bearer <access token>` (missing/invalid token -> `401` from the auth layer; codes
not covered here). Permission is "any of" the listed keys; otherwise `403 PERMISSION_DENIED`.

**Conventions for this module**

- Money is a decimal string with 2 decimals (`"1250.00"`). Quantity is a decimal string without
  trailing zeros (`"2.5"`). Money input pattern: `^\d{1,12}(\.\d{1,2})?$`; quantity input pattern:
  `^\d{1,9}(\.\d{1,3})?$`. Largest total: `TRANSACTION_MAX_TOTAL` (default `9999999999.99`).
- `occurredAt` in responses is an ISO-8601 string in the business timezone with offset (e.g.
  `2026-12-11T10:30:00+05:30`). Request `occurredAt` must be an ISO-8601 date-time WITH offset
  (`Z` or `+hh:mm`), a real instant, and not in the future (tolerance
  `TRANSACTION_FUTURE_TOLERANCE_MINUTES`, default 5 minutes). `createdAt` / `updatedAt` /
  `cancelledAt` are UTC ISO strings.
- Transaction `type`: `income | expense | refund`. `status`:
  `completed | partially_refunded | refunded | cancelled | draft` (`draft` is reserved; excluded
  from lists by default).
- Reference numbers are generated server-side, prefixed `INC-` / `EXP-` / `RFD-` (the exact format
  beyond the prefix is unverified).
- There is a single payment method per transaction (`paymentMethodId`); the API has no
  `payments[]` array and no line-item array. A transaction is one line
  (`quantity` x `unitPrice` - `discountAmount`).
- Record scope: `transaction:view_all` wins over `transaction:view_own`. Under `view_own` the
  caller only sees/mutates records where `recordedById` = caller; another user's record returns
  `404`, not `403`. Mutating callers without any view permission are treated as own-scope.
- Path `transactionId` must be a UUID; a non-UUID value returns `404 TRANSACTION_NOT_FOUND`.
- Write endpoints (create, edit, cancel, refund) are rejected with `409 DAY_CLOSED` when the
  affected business day (business timezone) already has a day closing. Idempotent replays return
  the stored response before this check runs.
- Common validation errors: `422 VALIDATION_FAILED` with `details[] = {field, code, message}` for
  body errors (detail codes: `REQUIRED, INVALID_FORMAT, TOO_SHORT, TOO_LONG, MUST_BE_POSITIVE,
  OUT_OF_RANGE, NOT_FOUND_OR_INACTIVE, IN_FUTURE, NOT_ALLOWED, MISMATCH`); `400 BAD_REQUEST` for
  invalid JSON body or invalid query params. Bodies are strict: unknown fields are rejected.

### Shared response shapes

**TransactionDetail** — returned by get, create, edit, cancel, and nested inside the refund-create
response:

```json
{
  "id": "uuid",
  "referenceNo": "INC-2026-000012",
  "type": "income",
  "status": "partially_refunded",
  "occurredAt": "2026-12-11T10:30:00+05:30",
  "category": { "id": "uuid", "name": "Sales", "status": "active" },
  "subcategory": { "id": "uuid", "name": "Retail", "status": "active" },
  "item": { "id": "uuid", "name": "Tea", "itemType": "product", "status": "active" },
  "customer": { "id": "uuid", "name": "Asha", "phone": "+91 98765 43210" },
  "payeeName": null,
  "quantity": "2.5",
  "unitPrice": "100.00",
  "subtotal": "250.00",
  "discountAmount": "10.00",
  "total": "240.00",
  "paymentMethod": { "id": "uuid", "name": "Cash" },
  "reason": null,
  "remarks": null,
  "printBill": false,
  "recordedBy": { "id": "uuid", "name": "Ravi" },
  "createdAt": "2026-12-11T05:00:00.000Z",
  "updatedAt": "2026-12-11T05:00:00.000Z",
  "updatedBy": null,
  "editCount": 0,
  "version": 1,
  "refundSummary": { "refundedAmount": "40.00", "refundableAmount": "200.00" },
  "refunds": [
    {
      "id": "uuid",
      "referenceNo": "RFD-2026-000003",
      "amount": "40.00",
      "status": "completed",
      "occurredAt": "2026-12-11T11:00:00+05:30",
      "reason": "Damaged"
    }
  ],
  "originalTransaction": null,
  "cancellation": null,
  "allowedActions": ["edit", "cancel_blocked_by_refunds", "refund"]
}
```

- Nested refs are the repository selects: category/subcategory `{id, name, status}`, item
  `{id, name, itemType, status}`, customer `{id, name, phone}`, paymentMethod / recordedBy /
  updatedBy / cancelledBy `{id, name}`; each may be `null`. Exact nested field set is taken from
  `repository.ts` selects (unverified at runtime).
- `refundSummary` is non-null only for `income`; `refunds` is only populated for income. For
  `type: "refund"`, `originalTransaction = {id, referenceNo, total, occurredAt}` and `reason` is
  the refund reason.
- `cancellation = {cancelledAt, cancelledBy, reason}` only when `status = "cancelled"`, else
  `null`.
- `allowedActions` is derived from the caller's permissions and the record's state (`[]` when
  cancelled): `edit` (needs `transaction:edit`), `cancel` or `cancel_blocked_by_refunds` (income
  with active refunds) (needs `transaction:cancel`), `refund` (needs `transaction:create`, income
  with refundable amount > 0).
- `version` is an integer used for optimistic locking; starts at 1, increments on each edit/cancel.

**TransactionListItem** — shape of each entry in the list endpoint's `data[]`:

```json
{
  "id": "uuid",
  "referenceNo": "INC-2026-000012",
  "type": "income",
  "status": "completed",
  "occurredAt": "2026-12-11T10:30:00+05:30",
  "total": "240.00",
  "category": { "id": "uuid", "name": "Sales" },
  "subcategory": null,
  "item": { "id": "uuid", "name": "Tea", "itemType": "product" },
  "customer": null,
  "payeeName": null,
  "paymentMethod": { "id": "uuid", "name": "Cash" },
  "recordedBy": { "id": "uuid", "name": "Ravi" }
}
```

Fields: `id, referenceNo, type, status, occurredAt, total, category{id,name}|null,
subcategory{id,name}|null, item{id,name,itemType}|null, customer{id,name}|null, payeeName,
paymentMethod{id,name}|null, recordedBy{id,name}|null`.

### GET /api/transactions

TXN-01: paginated, filterable list of transactions.

- Auth: `transaction:view_own` OR `transaction:view_all`. `view_all` returns every record;
  `view_own` returns only the caller's own records (`recordedById` is forced to the caller — a
  client-sent `recordedById` is ignored and `appliedFilters.recordedById` reports `[callerId]`).

**Path params:** none.

**Query params** (unknown params are ignored; invalid values of known params return
`400 BAD_REQUEST` with details). "CSV" means a comma-separated list, max
`FILTER_MAX_CSV_VALUES` (default 100) values, all of which must be valid.

| Name | Type | Default | Constraints |
|---|---|---|---|
| `page` | int | `1` | 1..10000 |
| `limit` | int | `20` | 1..100 |
| `search` | string | - | trimmed, 2..100 chars; blank = ignored. Case-insensitive match on referenceNo, payeeName, remarks, customer name/phone, item name; numeric search (`^\d+(\.\d{1,2})?$`) also matches total exactly |
| `type` | CSV enum | all | `income,expense,refund` |
| `status` | CSV enum | `completed,partially_refunded,refunded,cancelled` (no `draft`) | `completed,partially_refunded,refunded,cancelled,draft` |
| `datePreset` | enum | - | `today,yesterday,this_week,last_week,last_7_days,this_month,last_month,last_30_days,this_year,last_year` (business timezone). Cannot combine with `dateFrom`/`dateTo` |
| `dateFrom` | string | - | `YYYY-MM-DD` (start of business day) or ISO date-time with offset |
| `dateTo` | string | - | same formats; date-only is inclusive of that whole day; must not be before `dateFrom` |
| `categoryId`, `subcategoryId`, `itemId`, `customerId`, `paymentMethodId`, `recordedById` | CSV UUID | - | UUIDs |
| `refundable` | `true\|false` | - | `true`: income, status completed/partially_refunded, total > 0. `false`: income that is refunded/cancelled/draft or total <= 0 |
| `sortBy` | enum | `occurredAt` | `occurredAt,total,createdAt,referenceNo` |
| `sortOrder` | enum | `desc` | `asc,desc` |

**200 — success**

`data` is an array of `TransactionListItem`. `meta` adds
`{page, limit, total, totalPages, hasNextPage, sortBy, sortOrder, appliedFilters, scope}` where
`scope` is `"own"` or `"all"`. `appliedFilters` echoes the resolved filters, always including
`status` (the resolved default); when `datePreset` is used it also reports the resolved
`dateFrom`/`dateTo`.

```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "referenceNo": "INC-2026-000012",
      "type": "income",
      "status": "completed",
      "occurredAt": "2026-12-11T10:30:00+05:30",
      "total": "240.00",
      "category": { "id": "uuid", "name": "Sales" },
      "subcategory": null,
      "item": { "id": "uuid", "name": "Tea", "itemType": "product" },
      "customer": null,
      "payeeName": null,
      "paymentMethod": { "id": "uuid", "name": "Cash" },
      "recordedBy": { "id": "uuid", "name": "Ravi" }
    }
  ],
  "meta": {
    "requestId": "req_1a2b3c4d5e6f",
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1,
    "hasNextPage": false,
    "sortBy": "occurredAt",
    "sortOrder": "desc",
    "scope": "all",
    "appliedFilters": { "status": ["completed", "partially_refunded", "refunded", "cancelled"] }
  }
}
```

**400 — bad request**

```json
{
  "success": false,
  "error": {
    "code": "BAD_REQUEST",
    "message": "Invalid query parameters.",
    "details": [{ "field": "dateFrom", "code": "OUT_OF_RANGE", "message": "dateFrom must not be after dateTo." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`datePreset` combined with `dateFrom`/`dateTo` reports detail code `INVALID_FORMAT`;
`dateFrom > dateTo` reports `OUT_OF_RANGE`.

**403 — permission denied**

```json
{
  "success": false,
  "error": { "code": "PERMISSION_DENIED", "message": "You do not have permission to perform this action.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### POST /api/transactions

TXN-02: create an income or an expense (idempotent).

- Auth: `transaction:create`. Recorder = caller.

**Headers**

`Idempotency-Key: <UUID v4>` is REQUIRED (case-insensitive, trimmed, stored lowercase); missing or
not a UUID v4 returns `400 IDEMPOTENCY_KEY_REQUIRED`. `Content-Type: application/json`.

**Idempotency behaviour:** scoped per (user, key). The first call executes and stores the
status + body atomically with the create (serialised by an advisory lock, so concurrent calls with
the same key create only once). A replay with the same key, same endpoint and same body
(key-order-insensitive hash) returns the stored status and body (`201`) with response header
`Idempotent-Replayed: true`; nothing new is written. The same key with a different body or
endpoint returns `409 IDEMPOTENCY_KEY_REUSED`. Keys expire after `IDEMPOTENCY_KEY_TTL_HOURS`
(default 168 h); an expired key is treated as new. Failed (error) requests are not stored, so they
can be retried with the same key.

**Request body**

Discriminated on `type`. `type: "refund"` returns `422 USE_REFUND_ENDPOINT`; a missing/unknown
`type` returns `422 VALIDATION_FAILED` (field `type`).

Income (`type: "income"`):

| Field | Type | Req | Notes |
|---|---|---|---|
| `type` | `"income"` | yes | |
| `occurredAt` | ISO date-time w/ offset | no | default now; not future |
| `categoryId` | uuid | yes | must be an income category, active |
| `subcategoryId` | uuid\|null | no | must belong to category, active |
| `itemId` | uuid\|null | no | must belong to the category (and subcategory if the item has one), active |
| `customerId` | uuid\|null | no | active |
| `quantity` | decimal string | yes | > 0, up to 3 decimals |
| `unitPrice` | money string | yes | >= 0 |
| `discountAmount` | money string | no | default `"0.00"`; must be <= subtotal |
| `paymentMethodId` | uuid | yes | active |
| `remarks` | string\|null | no | max 500 |
| `printBill` | boolean | no | default false |

Server computes `subtotal = quantity x unitPrice`, `total = subtotal - discountAmount`.

```json
{
  "type": "income",
  "categoryId": "uuid",
  "itemId": "uuid",
  "customerId": "uuid",
  "quantity": "2.5",
  "unitPrice": "100.00",
  "discountAmount": "10.00",
  "paymentMethodId": "uuid",
  "remarks": "walk-in",
  "printBill": true
}
```

Expense (`type: "expense"`): `type`, `occurredAt?`, `categoryId` (expense category),
`subcategoryId?`, `payeeName?` (trimmed, max 120, nullable), `amount` (money string, > 0),
`paymentMethodId`, `remarks?` (max 500). Stored with `quantity: "1"`,
`unitPrice = subtotal = total = amount`.

```json
{
  "type": "expense",
  "categoryId": "uuid",
  "payeeName": "Landlord",
  "amount": "5000.00",
  "paymentMethodId": "uuid"
}
```

**201 — created**

`data` is a `TransactionDetail` (`version: 1`, `status: "completed"`). Response headers:
`Location: /api/transactions/{id}`; `Idempotent-Replayed: true` is added on replay.

```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "referenceNo": "INC-2026-000012",
    "type": "income",
    "status": "completed",
    "version": 1,
    "...": "... full TransactionDetail, see Shared response shapes ..."
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**400 — idempotency key required**

```json
{
  "success": false,
  "error": { "code": "IDEMPOTENCY_KEY_REQUIRED", "message": "An Idempotency-Key header is required.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**400 — bad request** (invalid JSON body) — same shape as above with `"code": "BAD_REQUEST"`.

**403 — permission denied** — same shape as the list endpoint's 403.

**409 — idempotency key reused**

```json
{
  "success": false,
  "error": { "code": "IDEMPOTENCY_KEY_REUSED", "message": "This Idempotency-Key was already used with a different request.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — day closed**

```json
{
  "success": false,
  "error": { "code": "DAY_CLOSED", "message": "This business day is closed and can no longer be modified.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "itemId", "code": "NOT_FOUND_OR_INACTIVE", "message": "Item not found or inactive." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Also raised for: unknown reference id (`NOT_FOUND_OR_INACTIVE`), discount > subtotal / amount too
large (`OUT_OF_RANGE`), future date (`IN_FUTURE`).

**422 — use refund endpoint**

```json
{
  "success": false,
  "error": { "code": "USE_REFUND_ENDPOINT", "message": "Use POST /api/transactions/{transactionId}/refunds to create a refund.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — category kind mismatch**

```json
{
  "success": false,
  "error": { "code": "CATEGORY_KIND_MISMATCH", "message": "This category cannot be used for this transaction type.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — subcategory not in category**

```json
{
  "success": false,
  "error": { "code": "SUBCATEGORY_NOT_IN_CATEGORY", "message": "This subcategory does not belong to the selected category.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — reference inactive**

```json
{
  "success": false,
  "error": { "code": "REFERENCE_INACTIVE", "message": "A selected reference (category, subcategory, item, customer or payment method) is inactive.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### GET /api/transactions/{transactionId}

TXN-03: transaction detail (drawer).

- Auth: `transaction:view_own` OR `transaction:view_all` (under own-scope, another user's record
  returns `404`).

**Path params:** `transactionId` (UUID). **Query:** none. **Body:** none.

**200 — success**

```json
{
  "success": true,
  "data": { "...": "... full TransactionDetail, see Shared response shapes ..." },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**403 — permission denied** — same shape as the list endpoint's 403.

**404 — transaction not found**

```json
{
  "success": false,
  "error": { "code": "TRANSACTION_NOT_FOUND", "message": "Transaction not found.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### PATCH /api/transactions/{transactionId}

TXN-04: edit a transaction (audited, optimistic-locked).

- Auth: `transaction:edit`. Own-vs-all scope as above (record not visible -> `404`).
- No `Idempotency-Key` is read — the `version` check is the concurrency guard.

**Path params:** `transactionId` (UUID).

**Request body** (strict; all fields optional except `version`). Only fields valid for the
record's `type` may be present, otherwise `422 VALIDATION_FAILED` with detail `NOT_ALLOWED` per
field.

| Field | Type | Notes |
|---|---|---|
| `version` | int >= 1 | REQUIRED; must equal current `version` |
| `editReason` | string\|null | max 500; stored in audit |
| `occurredAt` | ISO date-time w/ offset | income, expense; not future; income: not after an existing active refund |
| `categoryId` | uuid | income, expense |
| `subcategoryId` | uuid\|null | income, expense |
| `itemId`, `customerId` | uuid\|null | income only |
| `quantity` | decimal string > 0 | income only |
| `unitPrice`, `discountAmount` | money string | income only |
| `amount` | money string > 0 | expense only |
| `payeeName` | string\|null | expense only (max 120) |
| `paymentMethodId` | uuid | income, expense, refund |
| `remarks` | string\|null | max 500; income, expense, refund |
| `printBill` | boolean | income only |
| `reason` | string 3..500 (trimmed) | refund only |

Editability per type: income = `occurredAt, categoryId, subcategoryId, itemId, customerId,
quantity, unitPrice, discountAmount, paymentMethodId, remarks, printBill`; expense = `occurredAt,
categoryId, subcategoryId, payeeName, amount, paymentMethodId, remarks`; refund = `reason,
remarks, paymentMethodId`. Totals and status are recomputed (income status is re-derived from the
refunded amount). Reference-activity checks run only for references that changed. If nothing
actually changes, the current detail is returned without bumping `version`.

```json
{ "version": 1, "unitPrice": "120.00", "quantity": "2", "editReason": "Price correction" }
```

**200 — success**

`data` is the updated `TransactionDetail` (`version` incremented, `editCount` from audit).

```json
{
  "success": true,
  "data": { "...": "... updated TransactionDetail ...", "version": 2, "editCount": 1 },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**400 — bad request** — same shape as the list endpoint's 400.

**403 — permission denied** — same shape as the list endpoint's 403.

**404 — transaction not found** — same shape as the detail endpoint's 404.

**409 — transaction cancelled**

```json
{
  "success": false,
  "error": { "code": "TRANSACTION_CANCELLED", "message": "This transaction is cancelled and read-only.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — version conflict**

```json
{
  "success": false,
  "error": {
    "code": "TRANSACTION_VERSION_CONFLICT",
    "message": "This transaction was changed by someone else. Reload and try again.",
    "details": { "currentVersion": 3 }
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — day closed** (current or new date falls in a closed business day) — same shape as the
create endpoint's 409 `DAY_CLOSED`.

**422 — validation failed** (also carries detail codes `NOT_ALLOWED`, `IN_FUTURE`, `OUT_OF_RANGE`
e.g. discount > subtotal or date after a refund) — same shape as the create endpoint's 422
`VALIDATION_FAILED`.

**422 — total below refunded**

```json
{
  "success": false,
  "error": { "code": "TOTAL_BELOW_REFUNDED", "message": "The new total cannot be less than the amount already refunded.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — category kind mismatch / subcategory not in category / reference inactive** — same shapes
as the create endpoint.

### POST /api/transactions/{transactionId}/cancel

TXN-05: cancel a transaction with a mandatory reason (never deletes).

- Auth: `transaction:cancel`. Own-vs-all scope as above.
- No `Idempotency-Key` is read.

**Path params:** `transactionId` (UUID).

**Request body** (strict):

| Field | Type | Req | Notes |
|---|---|---|---|
| `reason` | string | yes | trimmed, 3..500 chars |
| `version` | int >= 1 | yes | must equal current version |

```json
{ "reason": "Entered twice", "version": 2 }
```

Cancelling sets `status: "cancelled"` and records `cancelledAt`/`cancelledBy`/`reason`; cancelling
a refund recomputes the original income's `refundedAmount` and status. An income with active
(non-cancelled) refunds cannot be cancelled until those refunds are cancelled first.

**200 — success**

`data` is the `TransactionDetail` (`status: "cancelled"`, `cancellation` populated,
`allowedActions: []`).

```json
{
  "success": true,
  "data": {
    "...": "... TransactionDetail ...",
    "status": "cancelled",
    "cancellation": { "cancelledAt": "2026-12-11T06:00:00.000Z", "cancelledBy": { "id": "uuid", "name": "Ravi" }, "reason": "Entered twice" },
    "allowedActions": []
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**400 — bad request** — same shape as the list endpoint's 400.

**403 — permission denied** — same shape as the list endpoint's 403.

**404 — transaction not found** — same shape as the detail endpoint's 404.

**409 — already cancelled**

```json
{
  "success": false,
  "error": { "code": "TRANSACTION_ALREADY_CANCELLED", "message": "This transaction is already cancelled.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — version conflict**

```json
{
  "success": false,
  "error": { "code": "TRANSACTION_VERSION_CONFLICT", "message": "This transaction was changed by someone else. Reload and try again.", "details": { "currentVersion": 3 } },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — has active refunds**

```json
{
  "success": false,
  "error": { "code": "TRANSACTION_HAS_ACTIVE_REFUNDS", "message": "Cancel the active refunds on this transaction first.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — day closed** — same shape as the create endpoint's 409 `DAY_CLOSED`.

**422 — validation failed** — same shape as the create endpoint's 422 `VALIDATION_FAILED`.

### POST /api/transactions/{transactionId}/refunds

TXN-06: create a (partial or full) refund against an income (idempotent, original row locked).

- Auth: `transaction:create`. Own-vs-all scope as above (original not visible -> `404`).

**Path params:** `transactionId` — the ORIGINAL income's UUID.

**Headers / idempotency:** identical rules to `POST /api/transactions`: `Idempotency-Key` UUID v4
is required (`400 IDEMPOTENCY_KEY_REQUIRED` otherwise); a replay returns the stored `201` body
with header `Idempotent-Replayed: true`; a different body/endpoint with the same key returns
`409 IDEMPOTENCY_KEY_REUSED`. The endpoint string includes the original id, so the same key cannot
be reused across different originals.

**Request body** (strict):

| Field | Type | Req | Notes |
|---|---|---|---|
| `amount` | money string | yes | > 0; <= refundable amount (`total - active refunds`) |
| `reason` | string | yes | trimmed, 3..500 |
| `paymentMethodId` | uuid | yes | active payment method |
| `occurredAt` | ISO date-time w/ offset | no | default = later of now and original's date; not future; not before the original |
| `remarks` | string\|null | no | max 500 |

```json
{ "amount": "40.00", "reason": "Damaged goods", "paymentMethodId": "uuid" }
```

**201 — created**

Headers: `Location: /api/transactions/{refund.id}`; `Idempotent-Replayed: true` on replay.
`refund` is a full `TransactionDetail` (abbreviated below); original `status` becomes
`partially_refunded` or `refunded`.

```json
{
  "success": true,
  "data": {
    "refund": {
      "id": "uuid",
      "referenceNo": "RFD-2026-000003",
      "type": "refund",
      "status": "completed",
      "amount": "40.00",
      "reason": "Damaged goods",
      "originalTransaction": { "id": "uuid", "referenceNo": "INC-2026-000012", "total": "240.00", "occurredAt": "2026-12-11T10:30:00+05:30" },
      "...": "... rest of TransactionDetail ..."
    },
    "original": {
      "id": "uuid",
      "status": "partially_refunded",
      "refundSummary": { "refundedAmount": "40.00", "refundableAmount": "200.00" }
    }
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**400 — idempotency key required / bad request** — same shapes as the create endpoint.

**403 — permission denied** — same shape as the list endpoint's 403.

**404 — transaction not found** — same shape as the detail endpoint's 404.

**409 — idempotency key reused** — same shape as the create endpoint's 409
`IDEMPOTENCY_KEY_REUSED`.

**409 — refund original cancelled**

```json
{
  "success": false,
  "error": { "code": "REFUND_ORIGINAL_CANCELLED", "message": "Cannot refund a cancelled transaction.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — day closed** — same shape as the create endpoint's 409 `DAY_CLOSED`.

**422 — refund original not income**

```json
{
  "success": false,
  "error": { "code": "REFUND_ORIGINAL_NOT_INCOME", "message": "Only income transactions can be refunded.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — refund exceeds refundable**

```json
{
  "success": false,
  "error": {
    "code": "REFUND_EXCEEDS_REFUNDABLE",
    "message": "Some fields need your attention.",
    "details": [{ "field": "amount", "code": "OUT_OF_RANGE", "message": "At most 200.00 can still be refunded." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — validation failed** (`occurredAt` before original -> `OUT_OF_RANGE`; future date ->
`IN_FUTURE`; unknown payment method -> `NOT_FOUND_OR_INACTIVE`) — same shape as the create
endpoint's 422 `VALIDATION_FAILED`.

**422 — reference inactive** (payment method inactive) — same shape as the create endpoint's 422
`REFERENCE_INACTIVE`.

### GET /api/transactions/export

TXN-07: export the filtered list as a streamed file (synchronous, row-capped).

- Auth: `transaction:export`, AND the caller must also have `view_own` or `view_all` (otherwise
  `403 PERMISSION_DENIED`). Scope rules and filtering are identical to the list endpoint (same
  `resolveFilters`), so `view_own` exports only the caller's own rows.

**Path params:** none.

**Query params:** all list filters from `GET /api/transactions` (`search, type, status,
datePreset, dateFrom, dateTo, categoryId, subcategoryId, itemId, customerId, paymentMethodId,
recordedById, refundable, sortBy, sortOrder`, same defaults/constraints) EXCEPT `page`/`limit`
(not used; all matching rows are exported). Plus:

| Name | Type | Req | Constraints |
|---|---|---|---|
| `format` | enum | yes | `csv` or `xlsx` |

**200 — success (NOT the JSON envelope; raw stream)**

- `csv`: `Content-Type: text/csv; charset=utf-8`; UTF-8 BOM first, CRLF line endings, RFC-4180
  quoting.
- `xlsx`: `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`;
  single sheet named `Transactions`.
- Headers: `Content-Disposition: attachment; filename="gledflow-transactions-<range>.<ext>"`
  (`<from>_<to>` when a `dateFrom` is applied, otherwise just the end date, which defaults to
  today in the business timezone), `Cache-Control: no-store`, `X-Request-Id`,
  `X-Export-Row-Count` (expected row count).
- Columns, in order: `Reference No, Type, Status, Date, Category, Subcategory, Item, Customer,
  Customer Phone, Payee, Quantity, Unit Price, Discount, Total, Payment Method, Recorded By,
  Refund Reason, Remarks`. `Date` is the zoned ISO string. Free-text cells beginning with
  `= + - @ TAB CR` are prefixed with `'` (formula-injection guard); phone numbers that look like
  plain phones are left intact.
- Audit rows `transaction.exported` (start) and `transaction.export_finished` (status
  completed/aborted/failed, rows written) are written.

**400 — bad request** (missing/invalid `format` or filters)

```json
{
  "success": false,
  "error": { "code": "BAD_REQUEST", "message": "Invalid query parameters.", "details": [{ "field": "format", "code": "REQUIRED", "message": "format is required." }] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**403 — permission denied** — same shape as the list endpoint's 403.

**422 — export too large**

```json
{
  "success": false,
  "error": {
    "code": "EXPORT_TOO_LARGE",
    "message": "This export matches 62000 rows, which is more than the 50000 row limit. Narrow your filters and try again.",
    "details": []
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

(`matching rows > TRANSACTION_EXPORT_MAX_ROWS`, default 50000; the message states the actual count
and the limit.)

Errors during streaming after headers are already sent cannot be reported as an envelope (the
stream just terminates; client-visible behaviour in that case is unverified).

### Error code reference (this module)

| Status | Code |
|---|---|
| 400 | `BAD_REQUEST`, `IDEMPOTENCY_KEY_REQUIRED` |
| 403 | `PERMISSION_DENIED` |
| 404 | `TRANSACTION_NOT_FOUND` |
| 409 | `IDEMPOTENCY_KEY_REUSED`, `TRANSACTION_VERSION_CONFLICT`, `TRANSACTION_CANCELLED`, `TRANSACTION_ALREADY_CANCELLED`, `TRANSACTION_HAS_ACTIVE_REFUNDS`, `REFUND_ORIGINAL_CANCELLED`, `DAY_CLOSED` |
| 422 | `VALIDATION_FAILED`, `USE_REFUND_ENDPOINT`, `CATEGORY_KIND_MISMATCH`, `SUBCATEGORY_NOT_IN_CATEGORY`, `REFERENCE_INACTIVE`, `TOTAL_BELOW_REFUNDED`, `REFUND_EXCEEDS_REFUNDABLE`, `REFUND_ORIGINAL_NOT_INCOME`, `EXPORT_TOO_LARGE` |

---
# API reference: dashboard, analytics, reports, notifications, devices, audit logs, lookups, search

Conventions used below (the envelope itself is not repeated per endpoint; see `src/lib/common/http.ts`):

- All routes require a bearer session. Auth failures are `401` (`AUTH_TOKEN_INVALID` / `AUTH_TOKEN_EXPIRED`); a missing permission is `403 PERMISSION_DENIED`; unexpected failures are `500 INTERNAL_ERROR`. Only permissions are listed per endpoint; "any authenticated user" means `handleRoute` was given an empty permission list.
- Money is a decimal string (e.g. `"1250.00"`). Percentages (`changePct`, `sharePct`, `marginPct`, `growthPct`) are JSON numbers with one decimal, or `null`.
- Query-parse failure status differs by module (verified in code): **dashboard, analytics, audit-logs** → `422 VALIDATION_FAILED` with `details: [{ field, code, message }]`; **reports, notifications, search, lookups** → `400 BAD_REQUEST` ("One or more query parameters are invalid.") with `details: []`; request bodies (`parseBody`) → see Devices. Detail codes in use: `REQUIRED, INVALID_FORMAT, TOO_SHORT, TOO_LONG, MUST_BE_POSITIVE, OUT_OF_RANGE, NOT_FOUND_OR_INACTIVE, IN_FUTURE, NOT_ALLOWED, MISMATCH`.
- Integer params (`page`, `limit`) must match `^\d+$` and be within range, otherwise the validation error above.
- List meta shape: `{ requestId, page, limit, total, totalPages, hasNextPage, sortBy?, sortOrder?, appliedFilters?, ...extra }`.
- The generic error body below is reused verbatim wherever an endpoint only needs to reference it; per-endpoint sections below give the specific `code` and, where the source doc recorded one, the exact `message`/`details`. Where no exact message was recorded, a representative one consistent with the envelope convention is shown.

### Shared analytics range params (used by analytics and reports)

| Param | Type | Default | Notes |
|---|---|---|---|
| `datePreset` | enum | `this_month` (analytics only) | `today, yesterday, this_week, last_week, last_7_days, this_month, last_month, last_30_days, this_year, last_year` |
| `dateFrom`, `dateTo` | `YYYY-MM-DD` | none | real calendar dates; must be sent together; mutually exclusive with `datePreset` (`NOT_ALLOWED`); `dateFrom > dateTo` → `OUT_OF_RANGE`; `dateFrom` in the future → `IN_FUTURE`; `dateTo` after today is clamped to today |
| `compare` | enum | `previous_period` | `previous_period, previous_year, none` |

Range objects in responses: `range: { from, to, label }` (`label` = "This month", ..., or "Custom range"), `compareRange: { from, to, mode } | null`. A metric object is `{ value, previous, changePct, direction }` where `direction` is `up|down|flat|null`; with `compare=none`, `previous`/`changePct`/`direction` are `null`.

---

## Dashboard

### GET /api/dashboard/summary

DSH-01: KPI cards for one business day. The response shape is permission-dependent.

- Auth: permission `dashboard:view`.
  - `activity` is included only when the caller has a transaction view scope (`transaction:view_own` or `transaction:view_all`); `scope` in the response is `"own"`/`"all"` accordingly, or `null` if neither (exact scope string values are unverified against the `TListScope` type).
  - `financials` is included only when the caller has BOTH `analytics:view` and `transaction:view_all`; otherwise the key is omitted entirely (not zeroed).
- Cache: server-side 30s, invalidated on transaction writes. `asOf` in the response is always the response time.

**Query parameters**

| Param | Type | Default | Notes |
|---|---|---|---|
| `date` | `YYYY-MM-DD` | today (business timezone) | a future date fails validation (`IN_FUTURE`) |
| `compare` | enum | `previous_day` | `previous_day \| same_day_last_week \| none`; for "today" the comparison window is cut at the same elapsed time of day |

**200 — success**

```json
{
  "success": true,
  "data": {
    "date": "2026-12-11",
    "asOf": "2026-12-11T14:05:33+05:30",
    "scope": "all",
    "activity": { "transactionCount": 42, "incomeCount": 30, "expenseCount": 10, "refundCount": 2, "recordedByMeCount": 12 },
    "financials": {
      "sales":      { "value": "52000.00", "previous": "48000.00", "changePct": 8.3, "direction": "up" },
      "refunds":    { "value": "500.00",   "previous": "0.00",     "changePct": null, "direction": "up" },
      "netRevenue": { "value": "51500.00", "previous": "48000.00", "changePct": 7.3, "direction": "up" },
      "expenses":   { "value": "12000.00", "previous": "13000.00", "changePct": -7.7, "direction": "down" },
      "profit":     { "value": "39500.00", "previous": "35000.00", "changePct": 12.9, "direction": "up" },
      "collection": {
        "total": "51500.00",
        "byPaymentMethod": [ { "paymentMethod": { "id": "<uuid>", "name": "Cash" }, "amount": "30000.00" } ]
      }
    },
    "comparison": { "mode": "previous_day", "previousRange": { "from": "2026-12-10T00:00:00+05:30", "to": "2026-12-10T14:05:33+05:30" } }
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`profit` is an estimate: cost of goods is not included. With `compare=none`, `comparison.previousRange` is `null` and metric comparison fields are `null`. `date` echoes the resolved day; timestamps use the business timezone offset (example values shown).

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "date", "code": "IN_FUTURE", "message": "Date cannot be in the future." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**403 — permission denied**

```json
{
  "success": false,
  "error": { "code": "PERMISSION_DENIED", "message": "You do not have permission to perform this action.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

---

## Analytics

All analytics endpoints require permission `analytics:view`, are computed in the business timezone, exclude `cancelled` and `draft` transactions, and are cached 60s (`insights` 10 min) with invalidation on transaction writes. Range params are the shared table above. An invalid query on any analytics endpoint returns `422 VALIDATION_FAILED`.

### GET /api/analytics/summary

ANL-01: headline metrics, comparison and profitability waterfall.

- Auth: permission `analytics:view`.

**Query parameters**

Shared range params, plus:

| Param | Type | Default | Notes |
|---|---|---|---|
| `metrics` | comma list | all | from `grossRevenue, refunds, netRevenue, expenses, profit, margin, incomeCount, averageDailyExpense`; an unknown value → `INVALID_FORMAT` |

**200 — success** (trimmed)

```json
{
  "success": true,
  "data": {
    "range": { "from": "2026-12-01", "to": "2026-12-11", "label": "This month" },
    "compareRange": { "from": "2026-11-01", "to": "2026-11-11", "mode": "previous_period" },
    "metrics": {
      "grossRevenue": { "value": "52000.00", "previous": "48000.00", "changePct": 8.3, "direction": "up" },
      "refunds": { "value": "500.00", "previous": "0.00", "changePct": null, "direction": "up" },
      "netRevenue": { "value": "51500.00", "previous": "48000.00", "changePct": 7.3, "direction": "up" },
      "expenses": { "value": "12000.00", "previous": "13000.00", "changePct": -7.7, "direction": "down" },
      "profit": { "value": "39500.00", "previous": "35000.00", "changePct": 12.9, "direction": "up" },
      "margin": { "value": 76.7, "previous": 72.9, "changePct": 5.2, "direction": "up" },
      "incomeCount": { "value": 30, "previous": 28, "changePct": 7.1, "direction": "up" },
      "averageDailyExpense": { "value": "1090.91", "previous": "1181.82", "changePct": -7.7, "direction": "down" }
    },
    "largestExpense": { "amount": "4000.00", "category": { "id": "<uuid>", "name": "Rent" }, "occurredOn": "2026-12-03" },
    "waterfall": [
      { "step": "grossRevenue", "value": "52000.00" },
      { "step": "refunds", "value": "-500.00" },
      { "step": "netRevenue", "value": "51500.00" },
      { "step": "expenses", "value": "-12000.00" },
      { "step": "profit", "value": "39500.00" }
    ]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Only requested metrics appear under `metrics`. `largestExpense` is present when `metrics` is omitted or includes `expenses`, and is `null` when there are none (its `category` may also be `null`). `waterfall` appears only when all five of `grossRevenue, refunds, netRevenue, expenses, profit` are requested (or `metrics` omitted); `refunds` and `expenses` are negated in the waterfall.

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "metrics", "code": "INVALID_FORMAT", "message": "metrics contains an unknown value." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**403 — permission denied**

```json
{
  "success": false,
  "error": { "code": "PERMISSION_DENIED", "message": "You do not have permission to perform this action.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### GET /api/analytics/trends

ANL-02: zero-filled time series.

- Auth: permission `analytics:view`.

**Query parameters**

Shared range params, plus:

| Param | Type | Default | Notes |
|---|---|---|---|
| `granularity` | enum | `day` | `day \| week \| month \| year` |
| `metrics` | csv | all | from `grossRevenue, netRevenue, refunds, expenses, profit` |

**200 — success**

```json
{
  "success": true,
  "data": {
    "granularity": "day",
    "buckets": [
      { "start": "2026-12-01", "label": "1 Dec", "grossRevenue": "4000.00", "netRevenue": "4000.00", "refunds": "0.00", "expenses": "900.00", "profit": "3100.00" }
    ],
    "compareBuckets": [ { "start": "2026-11-01", "label": "1 Nov", "grossRevenue": "3500.00", "netRevenue": "3500.00", "refunds": "0.00", "expenses": "800.00", "profit": "2700.00" } ]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`compareBuckets` is present only when a comparison range exists. Bucket labels: day/week `"1 Dec"`, month `"Dec 2026"`; the year label format is unverified, as is the week-bucket start convention.

**422 — too many buckets**

```json
{
  "success": false,
  "error": { "code": "TOO_MANY_BUCKETS", "message": "The selected range and granularity produce too many buckets.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Returned when the range and granularity would exceed 400 buckets.

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "granularity", "code": "INVALID_FORMAT", "message": "granularity must be one of day, week, month, year." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### GET /api/analytics/breakdown

ANL-03: grouped totals.

- Auth: permission `analytics:view`.

**Query parameters**

Shared range params, plus:

| Param | Type | Default | Notes |
|---|---|---|---|
| `type` | enum, required | — | `income \| expense \| refund` |
| `dimension` | enum, required | — | `category \| subcategory \| paymentMethod \| dayOfWeek \| month \| hourOfDay` |
| `categoryId` | UUID | — | required when `dimension=subcategory`, forbidden otherwise; must exist and must be an expense category for `type=expense`, an income category otherwise |
| `limit` | int | 10 | 1-100; applies only to ranked dimensions `category \| subcategory \| paymentMethod` (the remainder goes to `otherValue`) |

Behaviour: `dayOfWeek` always returns 7 rows (keys `"1"`..`"7"`, Monday = 1) and `hourOfDay` 24 rows (`"00:00"`-style labels), zero-filled; `month` rows are in key order and carry no comparison (`previous`/`changePct` are `null`). Rows with a null category/subcategory are labelled `Uncategorised` / `No subcategory`.

**200 — success**

```json
{
  "success": true,
  "data": {
    "type": "income",
    "dimension": "category",
    "total": "52000.00",
    "rows": [
      { "key": "<categoryId>", "label": "Sales", "value": "40000.00", "count": 25, "sharePct": 76.9, "previous": "36000.00", "changePct": 11.1 }
    ],
    "otherValue": "0.00"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`key` is a string (UUID, weekday number, hour, or `YYYY-MM`) or `null`.

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "categoryId", "code": "REQUIRED", "message": "categoryId is required for dimension=subcategory." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`details[].field` is `"categoryId"` with `code` one of `REQUIRED | NOT_ALLOWED | NOT_FOUND_OR_INACTIVE | MISMATCH` depending on the violation.

### GET /api/analytics/items

ANL-04: product/service rankings and profitability, page-based.

- Auth: permission `analytics:view`.

**Query parameters**

Shared range params, plus:

| Param | Type | Default | Notes |
|---|---|---|---|
| `rankBy` | enum | `revenue` | `quantity \| revenue \| profit \| margin \| growth`; rows with a null rank value sort last in both directions |
| `sortOrder` | enum | `desc` | `asc \| desc` |
| `itemType` | enum | — | `product \| service`, optional |
| `categoryId` | UUID | — | optional |
| `limit` | int | 10 | 1-100 |
| `page` | int | 1 | 1-10000 |

**200 — success**: array in `data`; meta adds `costAvailable` (boolean, from the `ANALYTICS_COST_ENABLED` env flag).

```json
{
  "success": true,
  "data": [
    {
      "item": { "id": "<uuid>|null", "name": "Haircut", "itemType": "service", "category": "Salon" },
      "quantity": "12",
      "netRevenue": "6000.00",
      "cost": null,
      "profit": null,
      "marginPct": null,
      "revenueSharePct": 11.6,
      "growthPct": 5.0
    }
  ],
  "meta": { "requestId": "req_1a2b3c4d5e6f", "page": 1, "limit": 10, "total": 37, "totalPages": 4, "hasNextPage": true, "costAvailable": false }
}
```

Lines with no item are grouped as `item.id = null`, `name = "Unassigned"`. `cost`/`profit`/`marginPct` are `null` when cost data is unavailable (flag off, no item, or any income row lacking a cost snapshot). `growthPct` is `null` with `compare=none`.

**422 — cost data unavailable**

```json
{
  "success": false,
  "error": { "code": "COST_DATA_UNAVAILABLE", "message": "Cost data is not available for this business.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Returned when `rankBy=profit|margin` is requested while cost tracking is disabled.

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "compare", "code": "NOT_ALLOWED", "message": "compare cannot be none when rankBy is growth." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### GET /api/analytics/items/{itemId}

ANL-05: single item drill-in (inactive items stay analysable).

- Auth: permission `analytics:view`.

**Path parameters**

| Param | Type | Notes |
|---|---|---|
| `itemId` | UUID | a malformed id is treated as not found |

**Query parameters**

Shared range params, plus:

| Param | Type | Default | Notes |
|---|---|---|---|
| `granularity` | enum | `day` | `day \| week \| month \| year` |

**200 — success** (trimmed)

```json
{
  "success": true,
  "data": {
    "item": { "id": "<uuid>", "name": "Haircut", "itemType": "service", "category": "Salon", "status": "active" },
    "range": { "from": "2026-12-01", "to": "2026-12-11", "label": "This month" },
    "compareRange": null,
    "metrics": {
      "netRevenue": { "value": "6000.00", "previous": null, "changePct": null, "direction": null },
      "quantity":   { "value": "12", "previous": null, "changePct": null, "direction": null },
      "profit":     { "value": null, "previous": null, "changePct": null, "direction": null },
      "margin":     { "value": null, "previous": null, "changePct": null, "direction": null }
    },
    "costAvailable": false,
    "trend": { "granularity": "day", "buckets": [ { "start": "2026-12-01", "label": "1 Dec", "netRevenue": "500.00" } ] },
    "byDayOfWeek": [ { "dayOfWeek": 1, "label": "Monday", "netRevenue": "800.00", "transactionCount": 3 } ],
    "byMonth": [ { "month": "2026-12", "label": "Dec 2026", "netRevenue": "6000.00", "transactionCount": 12 } ],
    "topCustomers": [ { "customer": { "id": "<uuid>", "name": "A. Kumar" }, "netRevenue": "1500.00", "transactionCount": 3 } ],
    "insight": "<string or null; exact shape unverified>"
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`byDayOfWeek` has 7 entries; `byMonth` the last 12 months (oldest first); `topCustomers` at most 5. `insight`'s return type (`itemInsight()`) was not inspected in the source doc: unverified.

**404 — item not found**

```json
{
  "success": false,
  "error": { "code": "RESOURCE_NOT_FOUND", "message": "Item not found.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — too many buckets** / **422 — validation failed**: same shapes as ANL-02 / ANL-01.

### GET /api/analytics/insights

ANL-06: deterministic rule-based insights and opportunities (cached 10 min).

- Auth: permission `analytics:view`.

**Query parameters**

Shared range params, plus:

| Param | Type | Default | Notes |
|---|---|---|---|
| `limit` | int | 10 | 1-50; applied separately to each list |
| `kind` | enum | — | `insight \| opportunity`, optional; the other list is returned empty |

**200 — success**

```json
{
  "success": true,
  "data": {
    "generatedAt": "2026-12-11T14:05:33+05:30",
    "insufficientData": false,
    "insights": [
      { "id": "rev_share_top_item", "kind": "insight", "tone": "neutral", "message": "Haircut generated 38.2% of your revenue this month." }
    ],
    "opportunities": [
      { "id": "high_demand_low_margin", "kind": "opportunity", "tone": "info", "message": "Haircut is in high demand but has a low margin — consider a pricing review." }
    ]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

`tone` is `neutral|positive|warning|info`. Rule ids seen: `rev_share_top_item, expense_category_spike, best_worst_weekday, item_growing, item_declining, high_demand_low_margin, revenue_vs_previous`. With fewer than 14 days of history: `insufficientData: true` with both arrays empty. The `IInsight` interface may carry fields beyond `id`/`kind`/`tone`/`message`: unverified (only a partial read of the interface was available).

**422 — validation failed**: same shape as the other analytics endpoints, e.g. `{ "field": "kind", "code": "INVALID_FORMAT" }`.

---

## Reports

Types: `revenue`, `expense`, `profitability`. An unknown type → `404 REPORT_TYPE_NOT_FOUND`. Query validation failures on this module return `400 BAD_REQUEST` (not `422`).

**Report query parameters** (RPT-01 and RPT-02): shared range params, but **an explicit range is required** (`datePreset` or `dateFrom`+`dateTo`; otherwise detail code `REQUIRED`) — there is no `this_month` default. `compare` still defaults to `previous_period`. `granularity` (`day|week|month|year`) is optional; when omitted it is chosen automatically: ≤45 days → `day`, ≤18 months → `month`, else `year`. A custom range longer than 3 years → `422 DATE_RANGE_TOO_LARGE`.

### GET /api/reports/{reportType}

RPT-01: generate a report preview as JSON.

- Auth: permission `report:view`.

**Path parameters**

| Param | Type | Notes |
|---|---|---|
| `reportType` | enum | `revenue \| expense \| profitability` |

**Query parameters**

As described above (shared range params, range required, optional `granularity`).

**200 — success** (`IReportDocument`; section tables are `columns` + `rows` of cells, each a money string, number, or `null`)

```json
{
  "success": true,
  "data": {
    "reportType": "revenue",
    "title": "Revenue Report",
    "business": { "name": "Acme Salon", "currency": "INR" },
    "range": { "from": "2026-12-01", "to": "2026-12-11", "label": "This month" },
    "compareRange": { "from": "2026-11-01", "to": "2026-11-11", "mode": "previous_period" },
    "granularity": "day",
    "generatedAt": "2026-12-11T14:05:33+05:30",
    "generatedBy": { "id": "<uuid>", "name": "Admin" },
    "summary": {
      "grossRevenue": { "value": "52000.00", "previous": "48000.00", "changePct": 8.3, "direction": "up" },
      "refunds": { "value": "500.00", "previous": "0.00", "changePct": null, "direction": "up" },
      "netRevenue": { "value": "51500.00", "previous": "48000.00", "changePct": 7.3, "direction": "up" }
    },
    "sections": [
      { "key": "byCategory", "title": "Revenue by category", "columns": ["Category","Amount","Share %","Change %"], "rows": [["Sales","40000.00",76.9,11.1],["Other","0.00",null,null]] }
    ]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Section keys per type, in order:

- `revenue`: `byCategory`, `topItems` (top 10 by revenue), `series`, `refunds`. Summary: `grossRevenue, refunds, netRevenue`.
- `expense`: `byCategory`, `bySubcategory` (top 20 categories expanded), `series`, `largestExpenses` (top 10). Summary: `expenses` (metric), `averageDailyExpense` (decimal string), `largestExpense` (`{ amount, category, occurredOn }` or `null`).
- `profitability`: `waterfall`, `itemProfitability` (up to 500 items), `marginTrend`. Summary: `grossRevenue, refunds, netRevenue, expenses, profit, margin, costAvailable`. When item cost is disabled, `itemProfitability.rows` is `[]` and that section carries `unavailable: { code: "COST_DATA_UNAVAILABLE", message }` instead of being an HTTP error.

The `Other` row is appended to a breakdown section only when `otherValue` differs from `"0.00"`.

**404 — report type not found**

```json
{
  "success": false,
  "error": { "code": "REPORT_TYPE_NOT_FOUND", "message": "Unknown report type.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**400 — bad request** (query parse failure)

```json
{
  "success": false,
  "error": { "code": "BAD_REQUEST", "message": "One or more query parameters are invalid.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**422 — date range too large**

```json
{
  "success": false,
  "error": { "code": "DATE_RANGE_TOO_LARGE", "message": "The selected date range is too large.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Returned for a custom range longer than 3 years.

**422 — validation failed** (from range resolution)

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "dateFrom", "code": "REQUIRED", "message": "An explicit date range is required for reports." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Other detail codes seen from range resolution: `IN_FUTURE`, `OUT_OF_RANGE`.

**403 — permission denied**: same shape as Dashboard.

### GET /api/reports/{reportType}/export

RPT-02: download the same document as a file (synchronous; the file is the response body — there is no JSON envelope on success).

- Auth: permission `report:export` (note: **not** `report:view`).

**Path parameters**

Same as RPT-01 (`reportType`).

**Query parameters**

Same as RPT-01, plus a required `format`:

| Param | Type | Notes |
|---|---|---|
| `format` | enum, required | `csv \| xlsx \| pdf` |

**200 — success** (binary file, no JSON envelope)

Response headers:

| Header | Value |
|---|---|
| `Content-Type` | `text/csv; charset=utf-8` for `csv`, `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` for `xlsx`, `application/pdf` for `pdf` |
| `Content-Disposition` | `attachment; filename="gledflow-{reportType}-report.{format}"` |
| `Content-Length` | byte size of the file |
| `Cache-Control` | `no-store` |
| `X-Request-Id` | the request id |

Side effect: one audit row `report.exported` (metadata: `reportType`, `format`, `range`, `compare`, `granularity`, `bytes`).

**400 — bad request** (missing or invalid `format`, or other query parse failure)

```json
{
  "success": false,
  "error": { "code": "BAD_REQUEST", "message": "One or more query parameters are invalid.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**404 / 422 / 403**: same shapes as RPT-01 (`REPORT_TYPE_NOT_FOUND`, `DATE_RANGE_TOO_LARGE`, `VALIDATION_FAILED`, `PERMISSION_DENIED`) — all errors here use the JSON envelope even though success does not.

---

## Notifications

Any authenticated user; rows are always scoped to the JWT subject (there is no `userId` parameter). Another user's notification is reported as `404`, never `403`.

### GET /api/notifications

NTF-01: my notifications (paginated).

- Auth: any authenticated user.

**Query parameters**

| Param | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | 1-10000 |
| `limit` | int | 20 | 1-100 |
| `unreadOnly` | bool | `false` | `true \| false` |
| `sortOrder` | enum | `desc` | `asc \| desc`, sorted by `createdAt` |

**200 — success**: array in `data`.

```json
{
  "success": true,
  "data": [
    { "id": "<uuid>", "type": "<string>", "title": "Daily summary", "message": "...", "data": null, "readAt": null, "createdAt": "2026-12-11T08:30:00.000Z" }
  ],
  "meta": {
    "requestId": "req_1a2b3c4d5e6f",
    "page": 1, "limit": 20, "total": 12, "totalPages": 1, "hasNextPage": false,
    "sortBy": "createdAt", "sortOrder": "desc",
    "appliedFilters": { "unreadOnly": false },
    "unreadCount": 3
  }
}
```

`data` on each row is arbitrary JSON or `null`; `type` values are unverified. `unreadCount` in `meta` is the caller's total unread count (not just this page).

**400 — bad request**

```json
{
  "success": false,
  "error": { "code": "BAD_REQUEST", "message": "One or more query parameters are invalid.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### POST /api/notifications/{notificationId}/read

NTF-02: mark one of my notifications read. Idempotent; no request body; an already-read row keeps its original `readAt`.

- Auth: any authenticated user.

**Path parameters**

| Param | Type | Notes |
|---|---|---|
| `notificationId` | UUID | invalid format → `422 VALIDATION_FAILED` |

**200 — success**

```json
{
  "success": true,
  "data": { "id": "<uuid>", "readAt": "2026-12-11T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**404 — notification not found**

```json
{
  "success": false,
  "error": { "code": "NOTIFICATION_NOT_FOUND", "message": "Notification not found.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Returned for an unknown id or one not owned by the caller.

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "notificationId", "code": "INVALID_FORMAT", "message": "notificationId must be a valid UUID." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### POST /api/notifications/read-all

NTF-03: mark all my unread notifications read. No body.

- Auth: any authenticated user.

**200 — success**

```json
{
  "success": true,
  "data": { "updatedCount": 4 },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

---

## Devices

Push devices (Expo tokens) for the caller. There is **no** `GET /api/devices` route; only `POST /api/devices` and `DELETE /api/devices/{deviceId}` exist. The push token is never returned in a response.

### POST /api/devices

NTF-04: register or refresh an Expo push token for the caller (upsert by token).

- Auth: any authenticated user.

**Request body** (strict JSON object; unknown keys such as `userId` or `isActive` are rejected)

```json
{ "pushToken": "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]", "platform": "ios", "deviceName": "Raeez's iPhone" }
```

- `pushToken`: trimmed string, max 255 chars, must match `^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]{1,200}\]$`.
- `platform`: `ios | android`.
- `deviceName`: optional/nullable, trimmed, 1-120 chars.

Behaviour: a token is unique database-wide. Re-registering a token the caller already holds just refreshes it (never counts against the device limit). A token held by another user is moved to the caller (audited as `device.reassigned`; otherwise audited as `device.registered`). Reactivating an inactive device of the caller's own counts as new for the limit.

**201 — success**

```json
{
  "success": true,
  "data": { "id": "<uuid>", "platform": "ios", "isActive": true, "createdAt": "2026-12-11T09:00:00.000Z" },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**409 — device limit reached**

```json
{
  "success": false,
  "error": { "code": "DEVICE_LIMIT_REACHED", "message": "You have reached the maximum number of registered devices.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Returned when registering would exceed `NOTIFICATIONS_MAX_DEVICES_PER_USER` active devices for the caller (default 10).

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "pushToken", "code": "INVALID_FORMAT", "message": "pushToken is not a valid Expo push token." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Also returned for a bad `platform` value or an unknown body key.

**400 — bad request** (non-JSON body)

```json
{
  "success": false,
  "error": { "code": "BAD_REQUEST", "message": "The request body is not valid JSON.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

### DELETE /api/devices/{deviceId}

NTF-05: unregister one of my devices (logout). The row is deactivated, not deleted. Idempotent for the caller's own, already-inactive devices.

- Auth: any authenticated user.

**Path parameters**

| Param | Type | Notes |
|---|---|---|
| `deviceId` | UUID | invalid format → `422 VALIDATION_FAILED` (`INVALID_FORMAT`) |

**200 — success**

```json
{
  "success": true,
  "data": null,
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Audited as `device.unregistered`.

**404 — device not found**

```json
{
  "success": false,
  "error": { "code": "DEVICE_NOT_FOUND", "message": "Device not found.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Returned for an unknown id or another user's device.

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "deviceId", "code": "INVALID_FORMAT", "message": "deviceId must be a valid UUID." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

---

## Audit logs

### GET /api/audit-logs

AUD-01: search the audit trail (including per-transaction edit history). Read-only.

- Auth: permission `audit:view`.

**Query parameters**

| Param | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | 1-10000 |
| `limit` | int | 20 | 1-100 |
| `sortOrder` | enum | `desc` | `asc \| desc`, sorted by `createdAt` |
| `entityType` | enum | — | `transaction, user, role, category, subcategory, item, customer, payment_method, business, auth, export` |
| `entityId` | UUID | — | optional |
| `actorId` | UUID | — | optional |
| `action` | enum (spec vocabulary) | — | `create, update, cancel, refund, deactivate, reactivate, permissions_change, login, login_failed, password_reset, export`; each maps to one or more stored codes (e.g. `update` covers `transaction.updated`, `item.updated`, ...) |
| `startDate`, `endDate` | `YYYY-MM-DD` | — | real dates; `startDate > endDate` → `OUT_OF_RANGE`; day boundaries use the business timezone (assumed from the `timeZone` argument; exact inclusivity unverified) |

Invalid query → `422 VALIDATION_FAILED`.

**200 — success**: array in `data`.

```json
{
  "success": true,
  "data": [
    {
      "id": "<uuid>",
      "entityType": "transaction",
      "entityId": "<uuid>",
      "entityLabel": "TXN-0042",
      "action": "update",
      "event": "transaction.updated",
      "actor": { "id": "<uuid>", "name": "Admin", "email": "admin@example.com" },
      "oldValue": { "total": "100.00" },
      "newValue": { "total": "120.00" },
      "reason": null,
      "metadata": null,
      "requestId": "req_ab12cd34ef56",
      "client": { "ipAddress": "203.0.113.5", "userAgent": "Mozilla/5.0", "platform": "web" },
      "createdAt": "2026-12-11T09:00:00.000Z"
    }
  ],
  "meta": {
    "requestId": "req_1a2b3c4d5e6f",
    "page": 1, "limit": 20, "total": 134, "totalPages": 7, "hasNextPage": true,
    "sortBy": "createdAt", "sortOrder": "desc",
    "appliedFilters": { "entityType": null, "entityId": null, "actorId": null, "action": null, "startDate": null, "endDate": null }
  }
}
```

`action` is the spec value when one covers the stored code, otherwise the raw stored code; `event` is always the stored code. Session rows are reported with `entityType: "auth"`. `actor` may be `null`. Values under keys matching password/secret/token/hash/authorization/cookie/api key/otp/pin are replaced by `"[REDACTED]"`. In `meta.appliedFilters`, unset filters are `null`.

**422 — validation failed**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields need your attention.",
    "details": [{ "field": "startDate", "code": "OUT_OF_RANGE", "message": "startDate must not be after endDate." }]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**403 — permission denied**: same shape as Dashboard.

---

## Lookups

### GET /api/lookups

LKP-01: bootstrap lookups for any authenticated user.

- Auth: any authenticated user. The `staff` section additionally requires permission `user:manage` (omitted when absent, never returned empty); because content differs per audience, the `ETag` is computed per audience.

**Query parameters**

None accepted — the schema is `strictObject({})`. Supplying any query parameter is expected to fail with `400 BAD_REQUEST` (behaviour of `parseQuery` with a strict empty schema; not exercised in the source doc: unverified).

**Request headers**

| Header | Notes |
|---|---|
| `If-None-Match` | supports multiple tags and `*`; on a match the response is `304 Not Modified` with an empty body |

**Response headers** (both `200` and `304`)

| Header | Value |
|---|---|
| `ETag` | `"lk_<hash>"` |
| `X-Lookups-Version` | `lk_<hash>` |
| `Cache-Control` | `private, no-cache` |
| `Vary` | `Authorization` |
| `X-Request-Id` | present on both, explicit on `304` |

**200 — success**

```json
{
  "success": true,
  "data": {
    "version": "lk_3f9a1c2b...",
    "transactionTypes": ["income", "expense", "refund"],
    "transactionStatuses": ["completed", "partially_refunded", "refunded", "cancelled", "draft"],
    "itemTypes": ["product", "service"],
    "datePresets": ["today", "yesterday", "this_week", "last_week", "last_7_days", "this_month", "last_month", "last_30_days", "this_year", "last_year"],
    "compareOptions": ["previous_period", "previous_year", "none"],
    "granularities": ["day", "week", "month", "year"],
    "paymentMethods": [ { "id": "<uuid>", "name": "Cash", "sortOrder": 1 } ],
    "categories": {
      "income":  [ { "id": "<uuid>", "name": "Sales", "sortOrder": 1, "subcategories": [] } ],
      "expense": [ { "id": "<uuid>", "name": "Rent",  "sortOrder": 1, "subcategories": [] } ]
    },
    "staff": [ { "id": "<uuid>", "name": "Asha" } ]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

Only active records are listed (a subcategory needs an active parent). Limits: up to 500 staff, 100 payment methods. Each `subcategories` entry is `{ id, name, sortOrder }`. `version` is a content hash of the whole payload.

**304 — not modified**

No body. Headers as listed above.

**400 — bad request** (if a query parameter is supplied; unverified, see Query parameters above)

```json
{
  "success": false,
  "error": { "code": "BAD_REQUEST", "message": "One or more query parameters are invalid.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

**401 — unauthenticated**

```json
{
  "success": false,
  "error": { "code": "AUTH_TOKEN_INVALID", "message": "Invalid or missing access token.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

---

## Search

### GET /api/search

SRC-01: global search across transactions, customers, items and users. Each group is gated by its own permission inside the service; a group the caller may not read is omitted entirely (never a `403`).

- Auth: any authenticated user. Groups and their gating permission:
  - `transactions`: caller has `transaction:view_own` or `transaction:view_all` (own-scope callers only see their own records).
  - `customers`: `customer:view`.
  - `items`: `item:view`.
  - `users`: `user:manage`.

**Query parameters**

| Param | Type | Default | Notes |
|---|---|---|---|
| `q` | string, required | — | trimmed, 2-100 chars |
| `limit` | int | 5 | 1-20, applied per group |

**Response headers**

| Header | Value |
|---|---|
| `Cache-Control` | `private, no-store` |

**200 — success**

```json
{
  "success": true,
  "data": {
    "transactions": [ { "id": "<uuid>", "referenceNo": "TXN-0042", "type": "income", "total": "120.00", "occurredAt": "2026-12-11T09:00:00+05:30" } ],
    "customers":    [ { "id": "<uuid>", "name": "A. Kumar", "phone": "+919999999999" } ],
    "items":        [ { "id": "<uuid>", "name": "Haircut", "type": "service", "defaultPrice": "500.00" } ],
    "users":        [ { "id": "<uuid>", "name": "Asha", "username": "asha", "email": "asha@example.com", "phone": null, "status": "active", "role": { "id": "<uuid>", "name": "Manager" } } ]
  },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```

A present group with no matches is `[]`; a group the caller may not read is omitted from `data` entirely. Matching semantics (name, reference, phone digits with a 2-digit minimum) live in `src/lib/search/terms.ts` and are not documented here.

**400 — bad request**

```json
{
  "success": false,
  "error": { "code": "BAD_REQUEST", "message": "One or more query parameters are invalid.", "details": [] },
  "meta": { "requestId": "req_1a2b3c4d5e6f" }
}
```
