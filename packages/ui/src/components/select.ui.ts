import type { View } from '@effect/ui'
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Align, Side } from '@effect/ui-kit/Positioning'
import { Select as KitSelect, SelectItem as KitSelectItem } from '@effect/ui-kit/Select'
import { Effect, Schema, Stream } from 'effect'
import { Check, ChevronDown, ChevronUp } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

// Radix focuses the first item when a pointer opens a popper select that has no value; the kit highlights nothing there until the pointer moves, so the item announces itself to the kit as hovered.
// The same mount focuses the highlighted item: the kit focuses it once on open, before the items are drawn, so it fell on the popup; Radix focuses the selected option.
const HighlightFirstItem = Mount.make(
  'HighlightFirstItem',
  { args: { active: Schema.Boolean, focus: Schema.Boolean } },
  (node: HTMLElement, args, changes) => {
    const apply = ({ active, focus }: { readonly active: boolean; readonly focus: boolean }) =>
      Effect.sync(() => {
        if (active) {
          node.dispatchEvent(new MouseEvent('mouseenter'))
        }
        if (focus && document.activeElement !== node) {
          node.focus({ preventScroll: true })
        }
      })
    return apply(args).pipe(Effect.andThen(Stream.runForEach(changes, apply)), Effect.as(Component.noop))
  },
)

// A popup drawn before the kit has placed it can sit under a resting pointer for a moment; the hover and leave that sends the items would move the highlight off the selected item, so the popup ignores the pointer until it has settled.
const IgnorePointerWhilePlacing = Mount.make('IgnorePointerWhilePlacing', {}, (node: HTMLElement) =>
  Effect.sync(() => node.style.setProperty('pointer-events', 'none')).pipe(
    Effect.andThen(Effect.sleep('100 millis')),
    Effect.andThen(Effect.sync(() => node.style.removeProperty('pointer-events'))),
    Effect.as(Component.noop),
  ),
)

const SelectMessage = UiSchema.TaggedEnum({
  RequestedOpenSelect: {},
  RequestedCloseSelect: {},
  PickedSelectItem: { value: Schema.String },
})

export const SelectEvents = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Picked: { value: Schema.String },
})

export const SelectPosition = Schema.Literals(['popper', 'item-aligned'])

// The kit lists every option up front (`items`), where Radix learns them from the `SelectItem` children.
export const SelectProps = Schema.Struct({
  items: Schema.Array(KitSelectItem),
  value: Schema.optional(Schema.String),
  defaultValue: Schema.optional(Schema.String),
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  name: Schema.optional(Schema.String),
  form: Schema.optional(Schema.String),
  autoComplete: Schema.optional(Schema.String),
  // The trigger's id: the kit's trigger part writes it, so a later `.attr('id', ...)` on the trigger would win only by luck.
  id: Schema.optional(Schema.String),
  // `<SelectValue placeholder>`.
  placeholder: Schema.optional(Schema.String),
  // `<SelectContent position>`: shadcn's default is 'popper'.
  position: Schema.optional(SelectPosition),
  side: Schema.optional(Side),
  align: Schema.optional(Align),
  sideOffset: Schema.optional(Schema.Number),
  collisionPadding: Schema.optional(Schema.Number),
})

// Radix's Select keeps its own open state and value when uncontrolled; the kit's is controlled. This owner holds both, and a defined `open` or `value` prop wins.
export const Select = Html.component({
  name: 'UiSelect',
  props: SelectProps,
  model: Schema.Struct({ open: Schema.Boolean, value: Schema.NullOr(Schema.String) }),
  message: SelectMessage,
  events: SelectEvents,
}).make({
  init: ({ props }) => ({ open: props.defaultOpen ?? false, value: props.defaultValue ?? null }),
  update: {
    RequestedOpenSelect: ($) =>
      $.props.open === undefined
        ? $.evolve({ open: true }).emit(SelectEvents.RequestedOpen())
        : $.emit(SelectEvents.RequestedOpen()),
    RequestedCloseSelect: ($) =>
      $.props.open === undefined
        ? $.evolve({ open: false }).emit(SelectEvents.RequestedClose())
        : $.emit(SelectEvents.RequestedClose()),
    PickedSelectItem: ($, { value }) => {
      if (value === ($.props.value ?? $.model.value)) {
        return $.model
      }
      return $.props.value === undefined
        ? $.evolve({ value }).emit(SelectEvents.Picked({ value }))
        : $.emit(SelectEvents.Picked({ value }))
    },
  },
  parts: (p, model) => {
    const position = p.props.position ?? 'popper'
    return p.child(KitSelect, {
      props: {
        open: p.props.open ?? model.open,
        items: p.props.items,
        value: p.props.value ?? model.value,
        placeholder: p.props.placeholder,
        disabled: p.props.disabled,
        required: p.props.required,
        name: p.props.name,
        form: p.props.form,
        autoComplete: p.props.autoComplete,
        id: p.props.id,
        alignItemWithTrigger: position === 'item-aligned',
        side: p.props.side ?? 'bottom',
        align: p.props.align ?? 'start',
        sideOffset: p.props.sideOffset,
        collisionPadding: p.props.collisionPadding ?? 10,
        positionMethod: 'fixed',
      },
      onEmit: {
        RequestedOpen: () => SelectMessage.RequestedOpenSelect(),
        RequestedClose: () => SelectMessage.RequestedCloseSelect(),
        Picked: ({ value }) =>
          typeof value === 'string' && value !== '' ? SelectMessage.PickedSelectItem({ value }) : undefined,
        Settled: () => undefined,
      },
      // Radix's ItemText is a span; the kit's is a div.
      parts: (select) => ({
        ...select,
        position,
        pointerHighlight:
          select.open && select.placeholder && (select.openMethod === 'mouse' || select.openMethod === 'pen')
            ? (p.props.items.find((item) => item.disabled !== true)?.value ?? null)
            : null,
        itemText: p.part('span', (b) => b.attr('data-select-item-text', '')),
      }),
    })
  },
})

type DivPart = View.Part<'div', []>

// The kit keys an item's element with its value.
type KeyedDiv = View.PartTarget<'div'> & { readonly key: (key: string) => View.PartTarget<'div'> }

interface SelectParts {
  readonly open: boolean
  readonly mounted: boolean
  readonly selected: unknown
  readonly position: 'popper' | 'item-aligned'
  readonly pointerHighlight: string | null
  readonly highlighted: string | null
  readonly trigger: View.Part<'button', []>
  readonly value: View.Part<'span', []>
  readonly positioner: DivPart
  readonly popup: DivPart
  readonly list: DivPart
  readonly item: <B extends KeyedDiv>(options: {
    readonly element: B
    readonly value: string
  }) => ReturnType<B['attr']>
  readonly itemText: View.Part<'span', []>
  readonly itemIndicator: <B extends View.PartTarget<'span'>>(options: {
    readonly element: B
    readonly value: string
    readonly keepMounted?: boolean | undefined
  }) => ReturnType<B['attr']> | undefined
  readonly group: <B extends View.PartTarget<'div'>>(options: {
    readonly element: B
    readonly group: string
  }) => ReturnType<B['attr']>
  readonly groupLabel: <B extends View.PartTarget<'div'>>(options: {
    readonly element: B
    readonly group: string
  }) => ReturnType<B['attr']>
  readonly separator: DivPart
  readonly scrollUpArrow: <B extends View.PartTarget<'div'>>(options: {
    readonly element: B
    readonly keepMounted?: boolean | undefined
  }) => ReturnType<B['attr']> | undefined
  readonly scrollDownArrow: <B extends View.PartTarget<'div'>>(options: {
    readonly element: B
    readonly keepMounted?: boolean | undefined
  }) => ReturnType<B['attr']> | undefined
}

// A Radix SelectGroup / SelectItem needs the owner's closure to return the trigger's parent element:
// `Select(h, { props, onEmit, view: (select) => h.div.children(SelectContent(h, select, {...}), SelectTrigger(h, select, {...})) })`.
// The popup is drawn BEFORE the trigger so it cannot change which sibling is `:last-child`.

// `<SelectTrigger>`: the chevron is added after `children`.
export const SelectTrigger = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  select: SelectParts,
  options: {
    readonly size?: 'sm' | 'default' | undefined
    readonly class?: string | undefined
    readonly children: C
  },
) =>
  select
    .trigger(
      h.button
        .attrs({
          'data-slot': 'select-trigger',
          'data-size': options.size ?? 'default',
          'data-state': select.open ? 'open' : 'closed',
          'aria-autocomplete': 'none',
          dir: 'ltr',
        })
        .class(
          cn(
            "border-input data-[placeholder]:text-muted-foreground [&_svg:not([class*='text-'])]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 dark:hover:bg-input/50 flex w-fit items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-9 data-[size=sm]:h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
            options.class,
          ),
        ),
    )
    .children(options.children, Icon(h, 'ChevronDown', ChevronDown, { class: 'size-4 opacity-50' }))

// `<SelectValue>`: the kit draws the selected item's label or the placeholder; `children` replaces them (Radix showed the selected item's own content).
export const SelectValue = <Msg>(h: Html.H<Msg>, select: SelectParts) =>
  select.value(h.span.attr('data-slot', 'select-value').style({ pointerEvents: 'none' }))

export const SelectScrollUpButton = <Msg>(
  h: Html.H<Msg>,
  select: SelectParts,
  options?: { readonly class?: string | undefined },
) =>
  select
    .scrollUpArrow({
      element: h.div
        .attr('data-slot', 'select-scroll-up-button')
        .class(cn('flex cursor-default items-center justify-center py-1', 'inset-x-0 top-0 bg-popover', options?.class)),
    })
    ?.children(Icon(h, 'ChevronUp', ChevronUp, { class: 'size-4' }))

export const SelectScrollDownButton = <Msg>(
  h: Html.H<Msg>,
  select: SelectParts,
  options?: { readonly class?: string | undefined },
) =>
  select
    .scrollDownArrow({
      element: h.div
        .attr('data-slot', 'select-scroll-down-button')
        .class(
          cn('flex cursor-default items-center justify-center py-1', 'inset-x-0 bottom-0 bg-popover', options?.class),
        ),
    })
    ?.children(Icon(h, 'ChevronDown', ChevronDown, { class: 'size-4' }))

// `<SelectContent>`: the positioner stays in the DOM while closed (a hidden popover), so its items are drawn only while the popup shows.
export const SelectContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  select: SelectParts,
  options: { readonly class?: string | undefined; readonly children: C },
) => {
  const popper = select.position === 'popper'
  return select.positioner(h.div.class('ui-portal z-50 w-auto! min-w-max overflow-visible border-0 bg-transparent')).children(
    select.mounted
      ? select
          .popup(
            h.div
              .attrs({ 'data-slot': 'select-content', 'data-state': select.open ? 'open' : 'closed' })
              .style({ display: 'flex', flexDirection: 'column', outline: 'none', boxSizing: 'border-box' })
              .class(
                cn(
                  'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 relative z-50 max-h-(--available-height) min-w-[8rem] origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-md border shadow-md',
                  popper &&
                    'data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1',
                  options.class,
                ),
              )
              .onMount(IgnorePointerWhilePlacing()),
          )
          .children(
            SelectScrollUpButton(h, select),
            // Radix's viewport is the scroller, so it is the kit's list.
            select
              .list(
                h.div
                  .attrs({ 'data-radix-select-viewport': '' })
                  .style({ position: 'relative', flex: '1', overflow: 'hidden auto', scrollbarWidth: 'none' })
                  .class(
                    cn(
                      'p-1',
                      popper && 'h-[var(--anchor-height)] w-full min-w-[var(--anchor-width)] scroll-my-1',
                    ),
                  ),
              )
              .children(options.children),
            SelectScrollDownButton(h, select),
          )
      : undefined,
  )
}

export const SelectGroup = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  select: SelectParts,
  options: { readonly group: string; readonly children: C },
) => select.group({ element: h.div.attr('data-slot', 'select-group'), group: options.group }).children(options.children)

export const SelectLabel = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  select: SelectParts,
  options: { readonly group: string; readonly class?: string | undefined; readonly children: C },
) =>
  select
    .groupLabel({
      element: h.div
        .attr('data-slot', 'select-label')
        .class(cn('text-muted-foreground px-2 py-1.5 text-xs', options.class)),
      group: options.group,
    })
    .children(options.children)

// `<SelectItem value disabled>`: `disabled` lives in the `items` prop, which the kit reads.
export const SelectItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  select: SelectParts,
  options: { readonly value: string; readonly class?: string | undefined; readonly children: C },
) =>
  select
    .item({
      element: h.div
        .attrs({
          'data-slot': 'select-item',
          'data-state': select.selected === options.value ? 'checked' : 'unchecked',
        })
        .class(
          cn(
            "focus:bg-accent focus:text-accent-foreground [&_svg:not([class*='text-'])]:text-muted-foreground relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
            options.class,
          ),
        )
        .onMount(HighlightFirstItem({
            active: select.pointerHighlight === options.value,
            focus: select.open && select.highlighted === options.value,
          })),
      value: options.value,
    })
    .children(
      h.span
        .class('absolute right-2 flex size-3.5 items-center justify-center')
        .children(
          select
            .itemIndicator({ element: h.span, value: options.value })
            ?.children(Icon(h, 'Check', Check, { class: 'size-4' })),
        ),
      select.itemText(h.span).children(options.children),
    )

export const SelectSeparator = <Msg>(h: Html.H<Msg>, select: SelectParts, options?: { readonly class?: string | undefined }) =>
  select.separator(
    h.div.attr('data-slot', 'select-separator').class(cn('bg-border pointer-events-none -mx-1 my-1 h-px', options?.class)),
  )
