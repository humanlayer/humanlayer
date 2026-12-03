import type { Html } from '@effect/ui/html'

import { ToggleGroup, ToggleGroupItem, ToggleGroupRoot } from '../toggle-group.ui'

export type WeekRange = 4 | 8 | 12

export const WEEK_RANGES = [4, 8, 12] as const satisfies readonly WeekRange[]

// Call: `WeekRangeSelector(h, { key?, value, onChange: (range) => Msg, class?, available?, describedBy? })`. Like Radix, pressing the selected item again reports nothing.
export const WeekRangeSelector = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly value: WeekRange
    readonly onChange: (value: WeekRange) => Msg
    readonly class?: string | undefined
    readonly available?: readonly WeekRange[] | undefined
    readonly describedBy?: string | undefined
  },
) => {
  const available = input.available ?? WEEK_RANGES
  return ToggleGroup(h, {
    key: input.key,
    props: {
      type: 'single',
      value: String(input.value),
      items: WEEK_RANGES.map((range) => ({ value: String(range), disabled: !available.includes(range) })),
    },
    onEmit: {
      // The React handler ignored the empty value Radix reports when the pressed item is toggled off.
      Toggled: ({ value }) => (value[0] ? input.onChange(Number(value[0]) as WeekRange) : undefined),
    },
    view: (toggleGroup) =>
      ToggleGroupRoot(h, toggleGroup, { class: input.class })
        .attr('aria-describedby', input.describedBy)
        .children(
          WEEK_RANGES.map((range) =>
            ToggleGroupItem(h, toggleGroup, { value: String(range) })
              .attr('aria-label', `Last ${range} weeks`)
              .children(`${range} weeks`),
          ),
        ),
  })}
