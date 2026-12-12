import { ZERO, type TDecimal } from '../transactions/money';

import {
  INSIGHT_THRESHOLDS,
  InsightKind,
  InsightTone,
  type TInsightKind,
  type TInsightTone,
} from './constants';
import { WEEKDAYS } from './buckets';
import type { IItemMetrics } from './item-metrics';

export interface IInsight {
  readonly id: string;
  readonly kind: TInsightKind;
  readonly tone: TInsightTone;
  readonly message: string;
  readonly metric: Record<string, string | number | null>;
}

export interface IExpenseCategoryChange {
  readonly categoryId: string;
  readonly name: string;
  readonly value: TDecimal;
  readonly previous: TDecimal;
  readonly changePct: number | null;
}

export interface IWeekdayRevenue {
  /** ISO weekday: 1 = Monday .. 7 = Sunday. */
  readonly dayOfWeek: number;
  readonly value: TDecimal;
}

/** Everything the rules read, produced by the shared ANL-01 / ANL-03 / ANL-04 calculations. */
export interface IInsightContext {
  /** "this month", "in the last 7 days", "in this period" ... appended to sentences. */
  readonly period: string;
  readonly hasComparison: boolean;
  readonly revenueChangePct: number | null;
  readonly items: readonly IItemMetrics[];
  readonly expenseCategories: readonly IExpenseCategoryChange[];
  readonly weekdays: readonly IWeekdayRevenue[];
  readonly costAvailable: boolean;
}

export type TInsightRule = (context: IInsightContext) => IInsight[];

const rounded = (value: number): number => Math.round(value);
const verb = (change: number, up: string, down: string): string => (change >= 0 ? up : down);

/** 1. The item that earns the largest share of net revenue. */
export const topRevenueShareRule: TInsightRule = ({ items, period }) => {
  const top = items
    .filter(item => item.itemId !== null && item.revenueSharePct !== null)
    .sort((a, b) => b.netRevenue.comparedTo(a.netRevenue) || a.name.localeCompare(b.name))[0];
  if (!top || top.revenueSharePct === null || top.revenueSharePct <= 0) {
    return [];
  }
  return [
    {
      id: 'rev_share_top_item',
      kind: InsightKind.Insight,
      tone: InsightTone.Neutral,
      message: `${top.name} generated ${rounded(top.revenueSharePct)}% of your revenue ${period}.`,
      metric: { name: 'revenueSharePct', value: rounded(top.revenueSharePct), itemId: top.itemId },
    },
  ];
};

/** 2. The expense category whose total moved the most (beyond the threshold). */
export const expenseCategorySpikeRule: TInsightRule = ({
  expenseCategories,
  hasComparison,
  period,
}) => {
  if (!hasComparison) {
    return [];
  }
  const mover = expenseCategories
    .filter(
      category =>
        category.changePct !== null &&
        Math.abs(category.changePct) > INSIGHT_THRESHOLDS.expenseCategoryChangePct,
    )
    .sort(
      (a, b) =>
        Math.abs(b.changePct as number) - Math.abs(a.changePct as number) ||
        a.name.localeCompare(b.name),
    )[0];
  if (!mover || mover.changePct === null) {
    return [];
  }
  const up = mover.changePct > 0;
  return [
    {
      id: 'expense_category_spike',
      kind: InsightKind.Insight,
      tone: up ? InsightTone.Warning : InsightTone.Positive,
      message: `${mover.name} expenses ${verb(mover.changePct, 'increased', 'decreased')} ${rounded(
        Math.abs(mover.changePct),
      )}% ${period}.`,
      metric: { name: 'changePct', value: rounded(mover.changePct), categoryId: mover.categoryId },
    },
  ];
};

/** 3. Best and worst weekday by revenue. */
export const weekdayRule: TInsightRule = ({ weekdays }) => {
  const total = weekdays.reduce((sum, day) => sum.plus(day.value), ZERO);
  if (total.lte(0)) {
    return [];
  }
  const ranked = [...weekdays].sort(
    (a, b) => b.value.comparedTo(a.value) || a.dayOfWeek - b.dayOfWeek,
  );
  const best = ranked[0];
  const worst = ranked[ranked.length - 1];
  if (!best || !worst || best.dayOfWeek === worst.dayOfWeek || best.value.comparedTo(worst.value) === 0) {
    return [];
  }
  return [
    {
      id: 'best_worst_weekday',
      kind: InsightKind.Insight,
      tone: InsightTone.Neutral,
      message: `${WEEKDAYS[best.dayOfWeek - 1]} is your strongest day for revenue and ${
        WEEKDAYS[worst.dayOfWeek - 1]
      } your weakest.`,
      metric: { name: 'bestDayOfWeek', value: best.dayOfWeek, worstDayOfWeek: worst.dayOfWeek },
    },
  ];
};

/** 4. The fastest growing and fastest declining item (beyond the threshold). */
export const itemMomentumRule: TInsightRule = ({ items, hasComparison, period }) => {
  if (!hasComparison) {
    return [];
  }
  const movers = items.filter(
    item => item.itemId !== null && item.growthPct !== null && !item.netRevenuePrev.isZero(),
  );
  const byGrowth = [...movers].sort(
    (a, b) => (b.growthPct as number) - (a.growthPct as number) || a.name.localeCompare(b.name),
  );
  const growing = byGrowth[0];
  const declining = byGrowth[byGrowth.length - 1];
  const result: IInsight[] = [];
  if (growing && (growing.growthPct as number) > INSIGHT_THRESHOLDS.itemGrowthPct) {
    result.push({
      id: 'item_growing',
      kind: InsightKind.Insight,
      tone: InsightTone.Positive,
      message: `${growing.name} revenue grew ${rounded(growing.growthPct as number)}% ${period}.`,
      metric: {
        name: 'growthPct',
        value: rounded(growing.growthPct as number),
        itemId: growing.itemId,
      },
    });
  }
  if (
    declining &&
    declining !== growing &&
    (declining.growthPct as number) < -INSIGHT_THRESHOLDS.itemGrowthPct
  ) {
    result.push({
      id: 'item_declining',
      kind: InsightKind.Insight,
      tone: InsightTone.Warning,
      message: `${declining.name} revenue fell ${rounded(
        Math.abs(declining.growthPct as number),
      )}% ${period}.`,
      metric: {
        name: 'growthPct',
        value: rounded(declining.growthPct as number),
        itemId: declining.itemId,
      },
    });
  }
  return result;
};

/** 5. High-volume, low-margin items. Needs item cost ([D-15]); an observation, not a directive. */
export const highDemandLowMarginRule: TInsightRule = ({ items, costAvailable }) => {
  if (!costAvailable) {
    return [];
  }
  return items
    .filter(item => item.itemId !== null)
    .sort((a, b) => b.quantity.comparedTo(a.quantity) || a.name.localeCompare(b.name))
    .slice(0, INSIGHT_THRESHOLDS.highDemandTopN)
    .filter(item => item.marginPct !== null && item.marginPct < INSIGHT_THRESHOLDS.lowMarginPct)
    .map(item => ({
      id: 'high_demand_low_margin',
      kind: InsightKind.Opportunity,
      tone: InsightTone.Info,
      message: `${item.name} is in high demand but has a low margin — consider a pricing review.`,
      metric: { itemId: item.itemId },
    }));
};

/** 6. Revenue against the previous period. */
export const revenueVsPreviousRule: TInsightRule = ({ revenueChangePct, hasComparison }) => {
  if (
    !hasComparison ||
    revenueChangePct === null ||
    Math.abs(revenueChangePct) < INSIGHT_THRESHOLDS.revenueChangePct
  ) {
    return [];
  }
  return [
    {
      id: 'revenue_vs_previous',
      kind: InsightKind.Insight,
      tone: revenueChangePct > 0 ? InsightTone.Positive : InsightTone.Warning,
      message: `Revenue ${verb(revenueChangePct, 'increased', 'decreased')} ${rounded(
        Math.abs(revenueChangePct),
      )}% compared with the previous period.`,
      metric: { name: 'changePct', value: rounded(revenueChangePct) },
    },
  ];
};

/** [D-38] initial rule set, in display order. */
export const INSIGHT_RULES: readonly TInsightRule[] = [
  topRevenueShareRule,
  expenseCategorySpikeRule,
  weekdayRule,
  itemMomentumRule,
  highDemandLowMarginRule,
  revenueVsPreviousRule,
];

export function runInsightRules(
  context: IInsightContext,
  rules: readonly TInsightRule[] = INSIGHT_RULES,
): { insights: IInsight[]; opportunities: IInsight[] } {
  const all = rules.flatMap(rule => rule(context));
  return {
    insights: all.filter(entry => entry.kind === InsightKind.Insight),
    opportunities: all.filter(entry => entry.kind === InsightKind.Opportunity),
  };
}

/** Sentence appended to insight messages: "this month", "in the last 7 days", "in this period". */
export function periodPhrase(label: string): string {
  const lower = label.toLowerCase();
  if (lower === 'custom range') {
    return 'in this period';
  }
  return /^(this|today|yesterday)/.test(lower) ? lower : `in the ${lower}`;
}

/** ANL-05: one sentence about the item. */
export function itemInsight(item: IItemMetrics, hasComparison: boolean, period: string): string {
  if (item.netRevenue.isZero() && item.quantity.isZero()) {
    return `${item.name} had no sales ${period}.`;
  }
  if (hasComparison && item.growthPct !== null && item.growthPct !== 0) {
    return `${item.name} revenue ${verb(item.growthPct, 'grew', 'fell')} ${rounded(
      Math.abs(item.growthPct),
    )}% compared with the previous period.`;
  }
  const share =
    item.revenueSharePct === null ? '' : ` (${rounded(item.revenueSharePct)}% of revenue)`;
  return `${item.name} generated ${item.netRevenue.toFixed(2)} in revenue ${period}${share}.`;
}

const DAY_MS = 86_400_000;

/** Calendar days of history from the first qualifying transaction to today, inclusive (0 if none). */
export function historyDays(firstDay: string | null, today: string): number {
  if (firstDay === null) {
    return 0;
  }
  return (
    Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${firstDay}T00:00:00Z`)) / DAY_MS) +
    1
  );
}

export const hasEnoughHistory = (days: number): boolean =>
  days >= INSIGHT_THRESHOLDS.minHistoryDays;
