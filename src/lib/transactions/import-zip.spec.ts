import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { assertUncompressedSize } from './import-zip';

async function workbook(): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Transactions').addRow(['type', 'date', 'payment_method']);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

/** Rewrites the declared uncompressed size of the first central-directory entry. */
function withDeclaredSize(bytes: Uint8Array, size: number): Uint8Array {
  const copy = new Uint8Array(bytes);
  const view = new DataView(copy.buffer);
  for (let offset = copy.length - 22; offset >= 0; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      view.setUint32(view.getUint32(offset + 16, true) + 24, size, true);
      return copy;
    }
  }
  throw new Error('no end-of-central-directory record');
}

describe('assertUncompressedSize', () => {
  it('accepts a normal workbook', async () => {
    const bytes = await workbook();

    expect(() => assertUncompressedSize(bytes, 1_000_000)).not.toThrow();
  });

  it('refuses a workbook that declares more unpacked bytes than the limit', async () => {
    const bomb = withDeclaredSize(await workbook(), 900_000_000);

    expect(() => assertUncompressedSize(bomb, 50_000_000)).toThrow(/too large/);
  });

  it('refuses bytes that are not a zip archive', () => {
    expect(() => assertUncompressedSize(new Uint8Array(64), 1_000_000)).toThrow(/valid Excel/);
  });

  it('refuses a truncated file', () => {
    expect(() => assertUncompressedSize(new Uint8Array(5), 1_000_000)).toThrow(/valid Excel/);
  });
});
