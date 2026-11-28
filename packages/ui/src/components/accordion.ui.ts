import { UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Accordion as KitAccordion, AccordionItem as KitAccordionItem } from '@effect/ui-kit/Accordion'
import { ChevronDown } from 'lucide'
import { Schema } from 'effect'

import { cn } from '../lib/utils'
import { Icon } from '../effect-ui/icon'

const AccordionMessage = UiSchema.TaggedEnum({
  ToggledAccordion: { value: Schema.Array(Schema.String) },
})

// `value` is every open item: empty when none, one entry for `type: 'single'`.
export const AccordionEvents = UiSchema.TaggedEnum({
  Toggled: { value: Schema.Array(Schema.String) },
})

const ValueSchema = Schema.Union([Schema.String, Schema.Array(Schema.String)])

export const AccordionProps = Schema.Struct({
  type: Schema.Literals(['single', 'multiple']),
  // Radix: a string for 'single' ('' for none), an array for 'multiple'.
  value: Schema.optional(ValueSchema),
  defaultValue: Schema.optional(ValueSchema),
  collapsible: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(Schema.Literals(['vertical', 'horizontal'])),
})

const valuesOf = (value: string | ReadonlyArray<string> | undefined): ReadonlyArray<string> => {
  if (value === undefined || value === '') {
    return []
  }
  return typeof value === 'string' ? [value] : value
}

// Radix's Accordion keeps its own value when `value` is not given; the kit's is controlled. This owner holds it.
// `Toggled` always reports the request (Radix's `onValueChange`); with `value` given the caller decides.
// In 'single' mode without `collapsible` the open item cannot be closed, as in Radix.
// Call: `Accordion(h, { props: { type: 'single', collapsible: true, defaultValue: 'a' }, view: (accordion) => AccordionRoot(accordion, h.div.class('...')).children(AccordionItem(h, { value: 'a', children: (item) => [AccordionTrigger(h, item, { children: 'Title' }), AccordionContent(h, item, { children: 'Body' })] })) })`.
export const Accordion = Html.component({
  name: 'UiAccordion',
  props: AccordionProps,
  model: Schema.Struct({ value: Schema.Array(Schema.String) }),
  message: AccordionMessage,
  events: AccordionEvents,
}).make({
  init: ({ props }) => ({ value: valuesOf(props.defaultValue) }),
  update: {
    ToggledAccordion: ($, { value }) => {
      if ($.props.type === 'single' && value.length === 0 && $.props.collapsible !== true) {
        return $.model
      }
      return $.props.value === undefined
        ? $.evolve({ value }).emit(AccordionEvents.Toggled({ value }))
        : $.emit(AccordionEvents.Toggled({ value }))
    },
  },
  parts: (p, model) =>
    p.child(KitAccordion, {
      props: {
        value: p.props.value === undefined ? model.value : valuesOf(p.props.value),
        multiple: p.props.type === 'multiple',
        disabled: p.props.disabled,
        orientation: p.props.orientation ?? 'vertical',
      },
      onEmit: {
        Toggled: ({ value }) => AccordionMessage.ToggledAccordion({ value }),
      },
      parts: (accordion) => accordion,
    }),
})

export interface AccordionParts {
  readonly root: View.Part<'div', []>
}

// The root: `AccordionRoot(accordion, h.div.class('...'))`. Radix's Root has no data-slot and no classes of its own.
export const AccordionRoot = <B extends View.PartTarget<'div'>>(accordion: AccordionParts, element: B) =>
  accordion.root(element)

export interface AccordionItemParts {
  readonly open: boolean
  readonly disabled: boolean
  readonly root: View.Part<'div', []>
  readonly header: View.Part<'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6', []>
  readonly trigger: View.Part<'button', []>
  readonly panel: <B extends View.PartTarget<'div'>>(element: B) => ReturnType<B['attr']> | undefined
}

const stateOf = (item: AccordionItemParts) => (item.open ? 'open' : 'closed')

// One item (Radix `AccordionItem`): the shadcn item classes, and `children` receives the parts for `AccordionTrigger` and `AccordionContent`.
// It must be drawn inside the `Accordion` owner's view closure.
export const AccordionItem = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly value: string
    readonly disabled?: boolean | undefined
    readonly class?: string | undefined
    readonly children: (item: AccordionItemParts) => C
  },
) =>
  KitAccordionItem(h, {
    key: input.value,
    props: { value: input.value, disabled: input.disabled },
    view: (item) =>
      item
        .root(h.div)
        .attrs({ 'data-state': stateOf(item), 'data-disabled': item.disabled ? '' : undefined })
        .class(cn('border-b border-border', input.class))
        .children(input.children(item)),
  })

// The heading and trigger button, with the chevron that rotates while open.
export const AccordionTrigger = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  item: AccordionItemParts,
  input: { readonly class?: string | undefined; readonly children: C },
) =>
  item
    .header(h.h3)
    .attrs({ 'data-state': stateOf(item), 'data-disabled': item.disabled ? '' : undefined })
    .class('flex')
    .children(
      item
        .trigger(h.button)
        .attrs({ 'data-state': stateOf(item), 'data-disabled': item.disabled ? '' : undefined })
        .class(
          cn(
            'flex flex-1 items-center justify-between py-2 font-mono text-sm font-semibold transition-colors cursor-pointer [&[data-state=open]>svg]:rotate-180',
            input.class,
          ),
        )
        .children(
          input.children,
          Icon(h, 'ChevronDown', ChevronDown, {
            class: 'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
          }),
        ),
    )

// The panel, or `undefined` once closed (Radix unmounts it): `AccordionContent(h, item, { children })`.
export const AccordionContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  item: AccordionItemParts,
  input: { readonly class?: string | undefined; readonly children: C },
) =>
  item
    .panel(h.div)
    ?.attrs({ 'data-state': stateOf(item), 'data-disabled': item.disabled ? '' : undefined })
    .class(
      'overflow-hidden text-sm data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down',
    )
    .children(h.div.class(cn('pb-4 pt-0', input.class)).children(input.children))
