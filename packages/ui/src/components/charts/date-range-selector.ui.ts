import type { Html } from '@effect/ui/html'

import { ToggleGroup, ToggleGroupItem, ToggleGroupRoot } from '../toggle-group.ui'
import type { DateRange } from './date-range-selector'

const ranges = [
  { value: '7d', label: '7 days', ariaLabel: 'Last 7 days' },
  { value: '30d', label: '30 days', ariaLabel: 'Last 30 days' },
  { value: '90d', label: '90 days', ariaLabel: 'Last 90 days' },
] as const

// Call: `DateRangeSelector(h, { key?, value, onChange: (range) => Msg, class? })`. Like Radix, deselecting the pressed item reports '' (typed as DateRange, as the React cast did).
export const DateRangeSelector = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly value: DateRange
    readonly onChange: (value: DateRange) => Msg
    readonly class?: string | undefined
  },
) =>
  ToggleGroup(h, {
    key: input.key,
    props: { type: 'single', value: input.value, items: ranges.map(({ value }) => ({ value })) },
    onEmit: {
      // SAFETY: the React file cast Radix's string to DateRange the same way; '' means nothing is pressed.
      Toggled: ({ value }) => input.onChange((value[0] ?? '') as DateRange),
    },
    view: (toggleGroup) =>
      ToggleGroupRoot(h, toggleGroup, { class: input.class }).children(
        ranges.map(({ value, label, ariaLabel }) =>
          ToggleGroupItem(h, toggleGroup, { value }).attr('aria-label', ariaLabel).children(label),
        ),
      ),
  })
