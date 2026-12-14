import type { NextRequest } from 'next/server';

import { logger } from '@/lib/logger';

import { readTransactionConfig } from '../common/config';
import { ApiError, badRequest } from '../common/errors';

import { ErrorCode } from './constants';

export const IMPORT_FILE_FIELD = 'file';
/** Room for the multipart boundaries and field headers around the file itself. */
const MULTIPART_OVERHEAD_BYTES = 16 * 1024;
const HTTP_PAYLOAD_TOO_LARGE = 413;

export interface IUploadedFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

const payloadTooLarge = (): ApiError =>
  new ApiError(HTTP_PAYLOAD_TOO_LARGE, ErrorCode.ImportFileInvalid, 'The file is too large.');

/**
 * Buffers the request body, counting bytes as they arrive and stopping at `maxBytes`. The
 * declared Content-Length is only an early hint: a chunked upload has none, so the count is
 * what actually bounds memory.
 */
async function readLimitedBody(req: NextRequest, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > maxBytes) {
    throw payloadTooLarge();
  }
  if (!req.body) {
    throw badRequest('The request must be multipart/form-data with a file.');
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    // Chunks must be read in order, and the limit decides when to stop.
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw payloadTooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Reads the single uploaded file from a multipart request, within the configured size limit. */
export async function readUploadedFile(req: NextRequest): Promise<IUploadedFile> {
  const limit = readTransactionConfig().importMaxFileBytes + MULTIPART_OVERHEAD_BYTES;
  const body = await readLimitedBody(req, limit);
  let form: FormData;
  try {
    form = await new Response(body as BodyInit, {
      headers: { 'content-type': req.headers.get('content-type') ?? '' },
    }).formData();
  } catch (error) {
    logger.warn('Import upload was not valid multipart/form-data', { reason: String(error) });
    throw badRequest('The request must be multipart/form-data with a file.');
  }
  const file = form.get(IMPORT_FILE_FIELD);
  if (!(file instanceof File)) {
    throw badRequest(`Send the workbook in the "${IMPORT_FILE_FIELD}" field.`);
  }
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}
