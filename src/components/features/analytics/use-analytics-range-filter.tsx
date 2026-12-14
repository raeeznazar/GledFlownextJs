'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Checkbox } from '@/components/ui/Checkbox';
import { DateRangePicker } from '@/components/ui/DateRangePicker';
import { Select } from '@/components/ui/Select';

import {
  ANALYTICS_RANGE_OPTIONS,
  DEFAULT_ANALYTICS_RANGE_FILTER_STATE,
  resolveAnalyticsRangeFilter,
  type IAnalyticsRangeResult,
  type TAnalyticsRange,
  type TAnalyticsRangeFilterState,
} from './date-range-options';

/**
 * The Analytics pages' date-range filter: a checkbox switches between the preset `Select`
 * (default) and a `DateRangePicker` for an arbitrary custom range. One hook so both Analytics
 * pages share the exact same control and resolution logic.
 */
export function useAnalyticsRangeFilter(): { result: IAnalyticsRangeResult; control: ReactNode } {
  const [state, setState] = useState<TAnalyticsRangeFilterState>(DEFAULT_ANALYTICS_RANGE_FILTER_STATE);

  const result = useMemo(() => resolveAnalyticsRangeFilter(state, new Date()), [state]);

  const control = (
    <div className="flex flex-wrap items-center gap-3">
      <Checkbox
        id="analytics-range-custom"
        checked={state.custom}
        onChange={e =>
          setState(
            e.target.checked ? { custom: true } : DEFAULT_ANALYTICS_RANGE_FILTER_STATE,
          )
        }
        label="Custom range"
      />
      {state.custom ? (
        <DateRangePicker
          className="w-64"
          value={{ from: state.from, to: state.to }}
          onChange={next => setState({ custom: true, from: next.from, to: next.to })}
        />
      ) : (
        <div className="w-44">
          <Select
            aria-label="Date range"
            value={state.preset}
            onChange={e => setState({ custom: false, preset: e.target.value as TAnalyticsRange })}
            options={ANALYTICS_RANGE_OPTIONS}
          />
        </div>
      )}
    </div>
  );

  return { result, control };
}
