import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadCurrentUser } from '@/lib/auth/current-user';
import { authenticateRequest } from '@/lib/auth/require-auth';

import { ApiError, validationFailed } from './errors';
import { handleRoute, success } from './http';

vi.mock('@/lib/auth/require-auth', () => ({ authenticateRequest: vi.fn() }));
vi.mock('@/lib/auth/current-user', () => ({ loadCurrentUser: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

const authMock = vi.mocked(authenticateRequest);
const userMock = vi.mocked(loadCurrentUser);

const makeReq = (headers: Record<string, string> = {}): NextRequest =>
  ({ headers: new Headers(headers) }) as unknown as NextRequest;

const allowUser = (permissions: string[]): void => {
  authMock.mockResolvedValue({ ok: true, userId: 'u1', sessionId: 's1' } as never);
  userMock.mockResolvedValue({
    ok: true,
    user: { id: 'u1' },
    permissions,
    business: null,
  } as never);
};

describe('handleRoute', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('maps an authentication failure to 401 with a request id', async () => {
    authMock.mockResolvedValue({ ok: false, status: 401, code: 'X', message: 'no' } as never);
    const res = await handleRoute(makeReq(), [], async () => success({}, 'r'));
    const body = await res.json();
    expect(res.status).toBe(401);
    expect(body.error.code).toBe('X');
    expect(body.meta.requestId).toMatch(/^req_/);
    expect(res.headers.get('X-Request-Id')).toBe(body.meta.requestId);
  });

  it('returns 403 without leaking the required permission keys', async () => {
    allowUser(['a.read']);
    const res = await handleRoute(makeReq(), ['secret.write'], async () => success({}, 'r'));
    const text = JSON.stringify(await res.json());
    expect(res.status).toBe(403);
    expect(text).toContain('PERMISSION_DENIED');
    expect(text).not.toContain('secret.write');
  });

  it('passes through with a matching permission and echoes a valid x-request-id', async () => {
    allowUser(['a.read']);
    const res = await handleRoute(
      makeReq({ 'x-request-id': 'abcdefgh-123', 'x-client-platform': 'p'.repeat(100) }),
      ['a.read'],
      async ctx => {
        expect(ctx.audit.platform).toHaveLength(32);
        return success({ ok: true }, ctx.requestId);
      },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).meta.requestId).toBe('abcdefgh-123');
  });

  it('maps validation errors to 422 with details', async () => {
    allowUser([]);
    const res = await handleRoute(makeReq(), [], async () => {
      throw validationFailed([{ field: 'name', code: 'REQUIRED', message: 'Required' }]);
    });
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error.details).toHaveLength(1);
  });

  it('maps unknown errors to a generic 500 without leaking the message', async () => {
    allowUser([]);
    const res = await handleRoute(makeReq(), [], async () => {
      throw new Error('relation "secret_table" does not exist');
    });
    const text = JSON.stringify(await res.json());
    expect(res.status).toBe(500);
    expect(text).not.toContain('secret_table');
    expect(text).toContain('INTERNAL_ERROR');
  });

  it('keeps ApiError status and code', async () => {
    allowUser([]);
    const res = await handleRoute(makeReq(), [], async () => {
      throw new ApiError(409, 'CONFLICT', 'stale');
    });
    expect(res.status).toBe(409);
  });
});
