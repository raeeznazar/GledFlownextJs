import { and } from '@prisma/orm-postgres/orm-client';

import { db } from '@/prisma/db';

import { getCollection } from '../analytics/collection';
import { recordAudit, type IAuditContext } from '../common/audit.service';
import { currentTime } from '../common/dates';
import {
  asFieldProxy,
  orderByColumn,
  type TCondition,
  type TOrmHost,
  type TRawHost,
} from '../common/db-helpers';
import { validationFailed } from '../common/errors';
import { settingsMissing } from '../business/errors';
import { paginate, type IPageMeta } from '../common/pagination';
import {
  addDays,
  formatYmd,
  parseYmd,
  startOfZonedDay,
  todayInZone,
} from '../transactions/date-range';
import { formatMoney, toDecimal, ZERO, type TDecimal } from '../transactions/money';

import {
  CASH_METHOD_CODE,
  CASH_METHOD_NAME,
  DAY_CLOSING_AUDIT_ENTITY,
  DayClosingAuditAction,
} from './constants';
import {
  dayAlreadyClosed,
  dayClosingConflict,
  invalidDate,
  mapClosingUniqueViolation,
  varianceReasonRequired,
} from './errors';
import { lockBusinessDay } from './guard';
import {
  sortMethods,
  sumExpected,
  toClosedJson,
  toListItemJson,
  toOpenJson,
  type IExpectedMethod,
} from './mapper';
import {
  closingDateParamSchema,
  type TDayClosingCreate,
  type TDayClosingListQuery,
} from './schemas';

export interface IDayClosingActor {
  readonly userId: string;
  readonly timeZone: string;
}

const closingQuery = (host: TOrmHost) =>
  host.orm.public.DayClosing.include('closedBy', user => user.select('id', 'name')).include(
    'methodTotals',
  );

async function readCurrency(host: TOrmHost): Promise<string> {
  const settings = await host.orm.public.BusinessSettings.first();
  if (!settings) {
    throw settingsMissing();
  }
  return settings.currency;
}

/** The business day as UTC instants, from the business timezone (never the server's). */
export function dayWindow(date: string, timeZone: string): { fromInstant: Date; toInstant: Date } {
  const ymd = parseYmd(date);
  return {
    fromInstant: startOfZonedDay(ymd, timeZone),
    toInstant: startOfZonedDay(addDays(ymd, 1), timeZone),
  };
}

/** The cash method is found by its immutable code (name as a fallback); absent -> 0.00. */
export const expectedCashOf = (methods: readonly IExpectedMethod[]): TDecimal => {
  const byCode = methods.find(
    method => method.paymentMethodCode?.toLowerCase() === CASH_METHOD_CODE,
  );
  const cash =
    byCode ?? methods.find(method => method.paymentMethod.toLowerCase() === CASH_METHOD_NAME);
  return cash?.expectedAmount ?? ZERO;
};

/**
 * Expected collection per payment method for one business day: the shared collection formula
 * (income - refunds, non-cancelled; the same SQL behind DSH-01 and ANL-03) over the day window.
 * Every active payment method is listed (zero when idle); an inactive one only if it moved money.
 */
export async function calculateExpected(
  host: TOrmHost & TRawHost,
  date: string,
  timeZone: string,
): Promise<IExpectedMethod[]> {
  const [collection, methods] = await Promise.all([
    getCollection(host, dayWindow(date, timeZone), timeZone),
    host.orm.public.PaymentMethod.all(),
  ]);
  const amounts = new Map(collection.byPaymentMethod.map(entry => [entry.id, entry.amount]));
  return sortMethods(
    methods
      .filter(method => method.status === 'active' || amounts.has(method.id))
      .map(method => ({
        paymentMethodId: method.id,
        paymentMethod: method.name,
        paymentMethodCode: method.code,
        expectedAmount: amounts.get(method.id) ?? ZERO,
      })),
  );
}

function parseBusinessDate(raw: string, timeZone: string, now: Date): string {
  if (!closingDateParamSchema.safeParse(raw).success) {
    throw invalidDate();
  }
  if (raw > formatYmd(todayInZone(now, timeZone))) {
    throw invalidDate('A future date cannot be previewed or closed.');
  }
  return raw;
}

// ---- DAY-02 ---------------------------------------------------------------------------------

/** A closed day returns its stored snapshot; an open day is calculated and nothing is written. */
export async function getDay(
  actor: IDayClosingActor,
  rawDate: string,
  now: Date = currentTime(),
): Promise<Record<string, unknown>> {
  const date = parseBusinessDate(rawDate, actor.timeZone, now);
  const [stored, currency] = await Promise.all([
    closingQuery(db).where({ closingDate: date }).first(),
    readCurrency(db),
  ]);
  if (stored) {
    return toClosedJson(stored, currency);
  }
  const methods = await calculateExpected(db, date, actor.timeZone);
  return toOpenJson(date, currency, actor.timeZone, methods, expectedCashOf(methods));
}

// ---- DAY-01 ---------------------------------------------------------------------------------

export function listClosings(
  query: TDayClosingListQuery,
): Promise<{ items: Record<string, unknown>[]; meta: IPageMeta }> {
  const where = (row: object): TCondition => {
    const closing = asFieldProxy(row);
    const conditions: TCondition[] = [];
    if (query.dateFrom) {
      conditions.push(closing['closingDate'].gte(query.dateFrom));
    }
    if (query.dateTo) {
      conditions.push(closing['closingDate'].lte(query.dateTo));
    }
    return and(...conditions);
  };
  return paginate(
    {
      page: query.page,
      limit: query.limit,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
      appliedFilters: { dateFrom: query.dateFrom ?? null, dateTo: query.dateTo ?? null },
    },
    async window => {
      const [rows, count] = await Promise.all([
        closingQuery(db)
          .where(where)
          .orderBy(orderByColumn(query.sortBy, query.sortOrder))
          .limit(window.limit)
          .offset(window.offset)
          .all(),
        db.orm.public.DayClosing.where(where).aggregate(aggregate => ({
          total: aggregate.count(),
        })),
      ]);
      return { items: rows.map(toListItemJson), total: count.total };
    },
  );
}

// ---- DAY-03 ---------------------------------------------------------------------------------

/** Atomic: expected totals, the closing, its snapshots and the audit row commit together. */
export async function closeDay(
  actor: IDayClosingActor,
  audit: IAuditContext,
  input: TDayClosingCreate,
  now: Date = currentTime(),
): Promise<Record<string, unknown>> {
  if (input.closingDate > formatYmd(todayInZone(now, actor.timeZone))) {
    throw validationFailed([
      { field: 'closingDate', code: 'IN_FUTURE', message: 'A future day cannot be closed.' },
    ]);
  }
  try {
    return await db.transaction(async tx => {
      // Exclusive day lock: waits for in-flight writes on this day (they hold it shared) and
      // makes later writes see the closing; the unique index stays as the last line of defence.
      await lockBusinessDay(tx, input.closingDate, 'exclusive');
      if (await tx.orm.public.DayClosing.where({ closingDate: input.closingDate }).first()) {
        throw dayAlreadyClosed(input.closingDate);
      }
      // The server alone decides what was expected; the client only reports what it counted.
      const methods = await calculateExpected(tx, input.closingDate, actor.timeZone);
      const expectedCash = expectedCashOf(methods);
      const actualCash = toDecimal(input.actualCash);
      const variance = actualCash.minus(expectedCash);
      const reason = input.varianceReason?.trim() ? input.varianceReason.trim() : null;
      if (!variance.isZero() && reason === null) {
        throw varianceReasonRequired();
      }

      const closing = await tx.orm.public.DayClosing.create({
        closingDate: input.closingDate,
        businessTimezone: actor.timeZone,
        status: 'closed',
        expectedCash: formatMoney(expectedCash),
        actualCash: formatMoney(actualCash),
        cashVariance: formatMoney(variance),
        varianceReason: variance.isZero() ? null : reason,
        closedById: actor.userId,
        closedAt: now,
      });
      if (methods.length > 0) {
        await tx.orm.public.DayClosingPaymentMethodTotal.createAndCount(
          methods.map(method => ({
            dayClosingId: closing.id,
            paymentMethodId: method.paymentMethodId,
            paymentMethodName: method.paymentMethod,
            expectedAmount: formatMoney(method.expectedAmount),
          })),
        );
      }
      await recordAudit(tx, audit, {
        action: DayClosingAuditAction.Closed,
        entityType: DAY_CLOSING_AUDIT_ENTITY,
        entityId: closing.id,
        entityLabel: input.closingDate,
        reason: variance.isZero() ? null : reason,
        metadata: {
          closingDate: input.closingDate,
          expectedCash: formatMoney(expectedCash),
          actualCash: formatMoney(actualCash),
          cashVariance: formatMoney(variance),
          varianceReason: variance.isZero() ? null : reason,
          expectedTotal: formatMoney(sumExpected(methods)),
        },
      });

      const saved = await closingQuery(tx).where({ id: closing.id }).first();
      if (!saved) {
        throw dayClosingConflict();
      }
      return toClosedJson(saved, await readCurrency(tx));
    });
  } catch (error: unknown) {
    throw mapClosingUniqueViolation(error);
  }
}
