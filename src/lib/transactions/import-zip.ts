import { ApiError } from '../common/errors';

import { ErrorCode } from './constants';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_ENTRY_SIGNATURE = 0x02014b50;
const EOCD_MIN_LENGTH = 22;
const MAX_ZIP_COMMENT = 0xffff;
const CENTRAL_ENTRY_FIXED_LENGTH = 46;
/** A real workbook has a few dozen parts; anything near this is not one. */
const MAX_ZIP_ENTRIES = 1000;

const tooLarge = (): ApiError =>
  new ApiError(
    422,
    ErrorCode.ImportFileInvalid,
    'The workbook is too large once unpacked. Split it and upload in parts.',
  );

const malformed = (): ApiError =>
  new ApiError(422, ErrorCode.ImportFileInvalid, 'The file is not a valid Excel .xlsx workbook.');

function findEndOfCentralDirectory(view: DataView): number {
  const lowest = Math.max(0, view.byteLength - EOCD_MIN_LENGTH - MAX_ZIP_COMMENT);
  for (let offset = view.byteLength - EOCD_MIN_LENGTH; offset >= lowest; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      return offset;
    }
  }
  throw malformed();
}

/**
 * Adds up the uncompressed sizes the ZIP central directory declares, BEFORE anything is
 * inflated, and refuses a workbook whose total exceeds `maxBytes` (a zip bomb). Reads the
 * directory only; no entry is decompressed. A forged directory is still caught later by the
 * unzip library's own size checks and by the row cap.
 */
export function assertUncompressedSize(bytes: Uint8Array, maxBytes: number): void {
  if (bytes.byteLength < EOCD_MIN_LENGTH) {
    throw malformed();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEndOfCentralDirectory(view);
  const entryCount = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  if (entryCount > MAX_ZIP_ENTRIES) {
    throw tooLarge();
  }
  let total = 0;
  for (let entry = 0; entry < entryCount; entry += 1) {
    if (
      offset + CENTRAL_ENTRY_FIXED_LENGTH > view.byteLength ||
      view.getUint32(offset, true) !== CENTRAL_ENTRY_SIGNATURE
    ) {
      throw malformed();
    }
    total += view.getUint32(offset + 24, true);
    if (total > maxBytes) {
      throw tooLarge();
    }
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    offset += CENTRAL_ENTRY_FIXED_LENGTH + nameLength + extraLength + commentLength;
  }
}
