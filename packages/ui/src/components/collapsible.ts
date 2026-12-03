import { UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Collapsible as KitCollapsible } from '@effect/ui-kit/Collapsible'
import { Schema } from 'effect'

const CollapsibleMessage = UiSchema.TaggedEnum({
  ToggledCollapsible: { open: Schema.Boolean },
})

export const CollapsibleEvents = UiSchema.TaggedEnum({
  Toggled: { open: Schema.Boolean },
})

export const CollapsibleProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
})

// Radix's Collapsible keeps its own open state when `open` is not given; the kit's is controlled. This owner holds it.
// `Toggled` always reports the request (Radix's `onOpenChange`); with `open` given the caller decides.
// Call: `Collapsible(h, { props: { open, defaultOpen, disabled }, onEmit: { Toggled: ({ open }) => ... }, view: (collapsible) => CollapsibleRoot(collapsible, h.div.class('...')).children(CollapsibleTrigger(collapsible, h.button.class('...')).children('Toggle'), CollapsibleContent(collapsible, h.div)?.children('Body')) })`.
export const Collapsible = Html.component({
  name: 'UiCollapsible',
  props: CollapsibleProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: CollapsibleMessage,
  events: CollapsibleEvents,
}).make({
  init: ({ props }) => ({ open: props.defaultOpen ?? false }),
  update: {
    ToggledCollapsible: ($, { open }) =>
      $.props.open === undefined
        ? $.evolve({ open }).emit(CollapsibleEvents.Toggled({ open }))
        : $.emit(CollapsibleEvents.Toggled({ open })),
  },
  parts: (p, model) =>
    p.child(KitCollapsible, {
      // Radix keeps the closed content's element in the DOM, hidden: `space-y-*` on the root counts it.
      props: { open: p.props.open ?? model.open, disabled: p.props.disabled, keepMounted: true },
      onEmit: {
        Toggled: ({ open }) => CollapsibleMessage.ToggledCollapsible({ open }),
        Settled: () => undefined,
      },
      parts: (collapsible) => collapsible,
    }),
})

export interface CollapsibleParts {
  readonly open: boolean
  readonly disabled: boolean
  readonly root: View.Part<string, []>
  readonly trigger: View.Part<'button', []>
  readonly panel: <B extends View.PartTarget<string>>(element: B) => ReturnType<B['attr']> | undefined
}

const stateOf = (collapsible: CollapsibleParts) => (collapsible.open ? 'open' : 'closed')

// The root: `CollapsibleRoot(collapsible, h.div.class('space-y-2'))`; `asChild` is any other element builder.
export const CollapsibleRoot = <B extends View.PartTarget<string>>(collapsible: CollapsibleParts, element: B) =>
  collapsible.root(element).attrs({
    'data-slot': 'collapsible',
    'data-state': stateOf(collapsible),
    'data-disabled': collapsible.disabled ? '' : undefined,
  })

// The trigger button: `CollapsibleTrigger(collapsible, h.button.class('...'))`; a Button view function's builder works as `asChild`.
export const CollapsibleTrigger = <B extends View.PartTarget<'button'>>(collapsible: CollapsibleParts, element: B) =>
  collapsible.trigger(element).attrs({
    'data-slot': 'collapsible-trigger',
    'data-state': stateOf(collapsible),
    'data-disabled': collapsible.disabled ? '' : undefined,
  })

// The panel, hidden while closed (as Radix renders it); its children are drawn either way: `CollapsibleContent(collapsible, h.div.class('...'))?.children(...)`.
export const CollapsibleContent = <B extends View.PartTarget<string>>(collapsible: CollapsibleParts, element: B) =>
  collapsible
    .panel(element)
    ?.attrs({
      'data-slot': 'collapsible-content',
      'data-state': stateOf(collapsible),
      'data-disabled': collapsible.disabled ? '' : undefined,
    })
