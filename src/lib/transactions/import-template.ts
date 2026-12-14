import ExcelJS from 'exceljs';

import { db } from '@/prisma/db';

import { readTransactionConfig } from '../common/config';
import { EntityStatus } from '../common/constants';

import { MAX_PAYEE_LENGTH, MAX_REMARKS_LENGTH, TransactionType } from './constants';
import { IMPORT_TEMPLATES, type TImportTemplateKind } from './import-columns';

const GUIDE_SHEET_NAME = 'Guide';
const LISTS_SHEET_NAME = 'Valid values';
const COLUMN_WIDTH = 18;

const COMMON_GUIDE: readonly string[] = [
  'Date: YYYY-MM-DD, optionally with a time (YYYY-MM-DD HH:mm). It must be a real date',
  'and not in the future. If blank, the import time is used.',
  'Category and Subcategory: a name that does not exist yet is created for you on import, if you may create categories.',
  'A subcategory must belong to the category beside it, and needs one.',
  'Payment Method (required): an exact active payment method name, e.g. Cash or UPI.',
  `Remarks: free text, at most ${MAX_REMARKS_LENGTH} characters.`,
  'Money is a plain number with at most 2 decimals: 3200.50. No currency sign, no commas, no negatives.',
  'The whole file is checked first. Nothing is saved unless every row is valid.',
];

const GUIDE_LINES: Readonly<Record<TImportTemplateKind, readonly string[]>> = {
  [TransactionType.Expense]: [
    'One row per expense. Keep the header row on the "Expenses" sheet unchanged.',
    `Paid To: free text, at most ${MAX_PAYEE_LENGTH} characters (the payee).`,
    'Amount (required): a positive number, for example 3200.50.',
    ...COMMON_GUIDE,
  ],
  [TransactionType.Income]: [
    'One row per sale. Keep the header row on the "Income" sheet unchanged.',
    'Category (required): an income needs a category.',
    'Item: an active item that belongs to the category (and subcategory) beside it.',
    'Customer: a customer name (a new name is created for you, if you may create customers), or the phone number of an existing customer when two share a name.',
    'Quantity (required): positive, up to 3 decimals. Unit Price (required): per unit.',
    'Discount: optional, a plain amount taken off the subtotal.',
    ...COMMON_GUIDE,
  ],
};

interface IListRow {
  readonly name: string;
}

const listCategoryNames = async (): Promise<readonly IListRow[]> =>
  db.orm.public.Category.where({ status: EntityStatus.Active })
    .select('name')
    .orderBy([row => row.name.asc()])
    .limit(readTransactionConfig().importLookupMaxRows)
    .all();

const listPaymentMethodNames = async (): Promise<readonly IListRow[]> =>
  db.orm.public.PaymentMethod.where({ status: EntityStatus.Active })
    .select('name')
    .orderBy([row => row.name.asc()])
    .limit(readTransactionConfig().importLookupMaxRows)
    .all();

function addValidValues(
  workbook: ExcelJS.Workbook,
  categories: readonly IListRow[],
  paymentMethods: readonly IListRow[],
): void {
  const sheet = workbook.addWorksheet(LISTS_SHEET_NAME);
  sheet.addRow(['Categories', 'Payment methods']).font = { bold: true };
  const length = Math.max(categories.length, paymentMethods.length);
  for (let index = 0; index < length; index += 1) {
    sheet.addRow([categories[index]?.name ?? null, paymentMethods[index]?.name ?? null]);
  }
  sheet.columns.forEach(column => {
    column.width = COLUMN_WIDTH * 2;
  });
}

/**
 * The downloadable workbook for one kind: the sheet to fill in (its name tells the importer the
 * type, so rows need no `type` cell), a short guide and the valid names.
 */
export async function buildImportTemplate(kind: TImportTemplateKind): Promise<Uint8Array> {
  const spec = IMPORT_TEMPLATES[kind];
  const [categories, paymentMethods] = await Promise.all([
    listCategoryNames(),
    listPaymentMethodNames(),
  ]);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(spec.sheetName);
  sheet.addRow([...spec.headers]).font = { bold: true };
  sheet.columns.forEach(column => {
    column.width = COLUMN_WIDTH;
  });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  const guide = workbook.addWorksheet(GUIDE_SHEET_NAME);
  GUIDE_LINES[kind].forEach(line => guide.addRow([line]));
  guide.getColumn(1).width = 120;

  addValidValues(workbook, categories, paymentMethods);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
