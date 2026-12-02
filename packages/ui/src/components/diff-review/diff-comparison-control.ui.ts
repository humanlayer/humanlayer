import type { Html } from '@effect/ui/html'
import { History } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  type DropdownMenuParts,
  DropdownMenuTrigger,
} from '../dropdown-menu.ui'

/**
 * What the left side of every diff in the review is. `since-last-review` starts each file at
 * the version last marked reviewed, or at task start when there is none.
 */
export type DiffComparison = 'since-last-review' | 'since-task-start'

export const COMPARISON_LABELS: Record<DiffComparison, string> = {
  'since-last-review': 'Since last review',
  'since-task-start': 'Since task start',
}

export const COMPARISON_OPTIONS: readonly { value: DiffComparison; label: string; description: string }[] = [
  {
    value: 'since-last-review',
    label: COMPARISON_LABELS['since-last-review'],
    description: "Each file starts from the version you last reviewed, or from task start if you haven't reviewed it.",
  },
  {
    value: 'since-task-start',
    label: COMPARISON_LABELS['since-task-start'],
    description: 'Every file shows all changes made during the task.',
  },
]

type DivElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>

export const isDiffComparison = (value: string): value is DiffComparison =>
  COMPARISON_OPTIONS.some((option) => option.value === value)

// The menu's props, for a caller that owns the `DropdownMenu` itself (see `DiffComparisonMenuParts`).
export const diffComparisonMenuProps = (comparison: DiffComparison) =>
  ({
    items: COMPARISON_OPTIONS.map((option) => ({
      value: option.value,
      label: option.label,
      checked: option.value === comparison,
    })),
    align: 'end',
    collisionPadding: 8,
  }) as const

// The popup and the trigger, for a caller that draws them inside a parent it shares with other controls: the caller owns the `DropdownMenu` (props from `diffComparisonMenuProps`, `Picked` is `isDiffComparison(value)`) and puts both in its closure, popup first.
export const DiffComparisonMenuParts = <Msg>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  input: { readonly comparison: DiffComparison; readonly id?: string | undefined },
) => {
  const descriptionId = input.id ?? 'diff-comparison-control'
  const currentLabel = COMPARISON_LABELS[input.comparison].toLowerCase()
  return [
    DropdownMenuContent(h, menu, {
      class: 'w-72 max-w-[calc(100vw-1rem)]',
      children: [
        DropdownMenuLabel(h, { class: 'text-xs text-muted-foreground' }).children('Compare files'),
        DropdownMenuRadioGroup(h, menu).children(
          COMPARISON_OPTIONS.map((option) =>
            DropdownMenuRadioItem(h, menu, {
              value: option.value,
              checked: option.value === input.comparison,
              class: 'items-start',
              children: [
                h.span.class('flex min-w-0 flex-col gap-0.5').children(
                  h.span.class('text-sm').children(option.label),
                  h.span
                    .attr('id', `${descriptionId}-${option.value}`)
                    .class('text-xs text-muted-foreground')
                    .children(option.description),
                ),
              ],
            })
              .attrs({ 'aria-label': option.label, 'aria-describedby': `${descriptionId}-${option.value}` })
              .key(option.value),
          ),
        ),
      ],
    }),
    DropdownMenuTrigger(
      menu,
      Button(h, { variant: 'ghost', size: 'icon', class: 'relative size-8' }).attrs({
        'aria-label': `Compare files: ${currentLabel}`,
        title: `Showing changes ${currentLabel}`,
      }),
    ).children(
      Icon(h, 'History', History, { class: 'size-4' }),
      input.comparison === 'since-last-review' &&
        h.span
          .attrs({ 'aria-hidden': 'true', 'data-slot': 'comparison-mode-dot' })
          .class('absolute right-1.5 bottom-1.5 size-1.5 bg-accent ring-1 ring-background'),
    ),
  ] as const
}

// The popup is drawn in place before the trigger, so the trigger's parent element is passed in:
// `DiffComparisonControl(h, { key, parent: h.div.class('...'), comparison, onComparisonChange: (comparison) => Msg })`.
// `id` stands in for `useId`: it prefixes the option description ids, so pass a distinct one when two controls share a document.
export const DiffComparisonControl = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly parent: DivElement<Msg>
    readonly comparison: DiffComparison
    readonly onComparisonChange: (comparison: DiffComparison) => Msg
    readonly id?: string | undefined
  },
) =>
  DropdownMenu(h, {
    key: input.key,
    props: diffComparisonMenuProps(input.comparison),
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => undefined,
      Picked: ({ value }) => (isDiffComparison(value) ? input.onComparisonChange(value) : undefined),
    },
    view: (menu) => input.parent.children(...DiffComparisonMenuParts(h, menu, input)),
  })
