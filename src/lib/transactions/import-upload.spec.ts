import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

import { readUploadedFile } from './import-upload';

const URL_BASE = 'http://localhost/api/transactions/import';

const upload = (file: File | null, extraHeaders: Record<string, string> = {}): NextRequest => {
  const form = new FormData();
  if (file) {
    form.set('file', file);
  }
  return new NextRequest(URL_BASE, { method: 'POST', body: form, headers: extraHeaders });
};

describe('readUploadedFile', () => {
  it('returns the file name and bytes', async () => {
    const request = upload(new File([new Uint8Array([1, 2, 3])], 'sales.xlsx'));

    const result = await readUploadedFile(request);

    expect(result.name).toBe('sales.xlsx');
    expect([...result.bytes]).toEqual([1, 2, 3]);
  });

  it('refuses a body larger than the limit even when no Content-Length is declared', async () => {
    vi.stubEnv('TRANSACTION_IMPORT_MAX_FILE_BYTES', '1000');
    const big = new File([new Uint8Array(40_000)], 'big.xlsx');

    await expect(readUploadedFile(upload(big))).rejects.toMatchObject({ status: 413 });
    vi.unstubAllEnvs();
  });

  it('refuses early when the declared Content-Length is over the limit', async () => {
    vi.stubEnv('TRANSACTION_IMPORT_MAX_FILE_BYTES', '1000');
    const request = upload(new File([new Uint8Array(4)], 'a.xlsx'), {
      'content-length': '999999',
    });

    await expect(readUploadedFile(request)).rejects.toMatchObject({ status: 413 });
    vi.unstubAllEnvs();
  });

  it('rejects a request without the file field', async () => {
    await expect(readUploadedFile(upload(null))).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a body that is not multipart/form-data', async () => {
    const request = new NextRequest(URL_BASE, {
      method: 'POST',
      body: 'plain text',
      headers: { 'content-type': 'text/plain' },
    });

    await expect(readUploadedFile(request)).rejects.toMatchObject({ status: 400 });
  });
});
