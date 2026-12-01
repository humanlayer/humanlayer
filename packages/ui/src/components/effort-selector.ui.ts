import { type Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { PositionerFields } from '@effect/ui-kit/Positioning'
import { Effect, Schema, Stream } from 'effect'
import { Pencil } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Button } from './button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from './dropdown-menu.ui'
import { Tooltip, TooltipContent, TooltipDivTrigger } from './tooltip.ui'

const STOPPED_KEYS = ['Enter', ' ', 'ArrowDown', 'ArrowUp']

// React's `onKeyDown` + `stopPropagation` kept these keys from the trigger's ancestors. The kit's handlers cannot stop propagation, so the mount does it on the host element, after the kit's delegated handler has run.
export const StopTriggerKeyPropagation = Mount.makeStream(
  'StopTriggerKeyPropagation',
  { args: {} },
  (node: HTMLElement) =>
    Stream.callback<Component.Noop>(
      Effect.fnUntraced(function* () {
        const host = node.closest('[data-island]')
        if (host === null) {
          return
        }
        const onKeyDown = (event: Event) => {
          if (
            event instanceof KeyboardEvent &&
            event.target instanceof Node &&
            node.contains(event.target) &&
            STOPPED_KEYS.includes(event.key)
          ) {
            event.stopPropagation()
          }
        }
        yield* Effect.acquireRelease(
          Effect.sync(() => host.addEventListener('keydown', onKeyDown)),
          () => Effect.sync(() => host.removeEventListener('keydown', onKeyDown)),
        )
      }),
    ),
)

export const EffortSelectorProps = Schema.Struct({
  effort: Schema.optional(Schema.NullOr(Schema.String)),
  levels: Schema.Array(Schema.String),
  selectorOpen: Schema.optional(Schema.Boolean),
  contentSide: PositionerFields.side,
  disabled: Schema.optional(Schema.Boolean),
})

export const EffortSelectorEvents = UiSchema.TaggedEnum({
  Picked: { effort: Schema.String },
  RequestedOpenSelector: {},
  RequestedCloseSelector: {},
})

const EffortSelectorMessage = UiSchema.TaggedEnum({
  PickedEffort: { effort: Schema.String },
  RequestedOpenSelectorMenu: {},
  RequestedCloseSelectorMenu: {},
})

export const EffortSelector = Html.component({
  name: 'UiEffortSelector',
  props: EffortSelectorProps,
  model: Schema.Struct({}),
  message: EffortSelectorMessage,
  events: EffortSelectorEvents,
}).make({
  init: () => ({}),
  update: {
    PickedEffort: ($, { effort }) => $.emit(EffortSelectorEvents.Picked({ effort })),
    RequestedOpenSelectorMenu: ($) => $.emit(EffortSelectorEvents.RequestedOpenSelector()),
    RequestedCloseSelectorMenu: ($) => $.emit(EffortSelectorEvents.RequestedCloseSelector()),
  },
  view: (h) => {
    const { effort, levels, selectorOpen, contentSide, disabled } = h.props
    const current = effort ?? ''
    return DropdownMenu(h, {
      props: {
        open: selectorOpen,
        items: levels.map((level) => ({ value: level, label: level, checked: level === current })),
        align: 'start',
        side: contentSide,
      },
      onEmit: {
        RequestedOpen: () => EffortSelectorMessage.RequestedOpenSelectorMenu(),
        RequestedClose: () => EffortSelectorMessage.RequestedCloseSelectorMenu(),
        Picked: ({ value }) => EffortSelectorMessage.PickedEffort({ effort: value }),
      },
      // Suppress the tooltip while the dropdown is open: otherwise it overlaps the menu and interferes with mouse selection.
      view: (menu) =>
        Tooltip(h, {
          // Radix closed the tooltip on the trigger's pointer down; the kit's stays open, so it is held closed while the menu is.
          props: { open: selectorOpen || menu.open ? false : undefined },
          view: (tooltip) =>
            TooltipDivTrigger(tooltip, h.div).children(
              DropdownMenuContent(h, menu, {
                children: [
                  DropdownMenuRadioGroup(h, menu).children(
                    levels.map((level) =>
                      DropdownMenuRadioItem(h, menu, {
                        value: level,
                        checked: level === current,
                        class: 'font-mono uppercase text-xs tracking-wider',
                        children: [level],
                      }),
                    ),
                  ),
                ],
              }),
              DropdownMenuTrigger(
                menu,
                Button(h, {
                  variant: 'outline',
                  size: 'sm',
                  class: cn(
                    'h-6 px-2 py-0 text-xs font-mono uppercase tracking-wider',
                    'border-muted-foreground/20 transition-colors duration-200',
                    disabled
                      ? 'cursor-not-allowed opacity-50'
                      : 'hover:border-muted-foreground/40 hover:text-primary hover:bg-primary/10',
                  ),
                })
                  // An explicit id keeps the kit's trigger key stable when the closure runs more than once per render.
                  .attr('id', h.id('trigger'))
                  .disabled(disabled === true),
                { disabled },
              )
                .onMount(StopTriggerKeyPropagation())
                .children(effort ?? 'EFFORT', !disabled && Icon(h, 'Pencil', Pencil, { class: 'h-3 w-3 ml-1.5 opacity-50' })),
              TooltipContent(h, tooltip, { children: [`Effort: ${effort ?? 'none'}`] }),
            ),
        }),
    })
  },
})
