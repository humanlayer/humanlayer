import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { RadioGroup as KitRadioGroup } from '@effect/ui-kit/RadioGroup'
import { Effect, Schema, Stream } from 'effect'
import { Square } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

const RadioGroupMessage = UiSchema.TaggedEnum({
  PickedRadio: { value: Schema.String },
  EnteredRadioGroup: {},
})

// Radix's group root is a tab stop that hands focus to the radio holding the roving tab stop (the checked one); the root itself holds focus at this point, so it is found from the document.
const ForwardRadioGroupFocus = Command.make('ui/ForwardRadioGroupFocus', {}, () =>
  Effect.sync(() => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active.getAttribute('role') === 'radiogroup') {
      const target =
        active.querySelector<HTMLElement>('[role=radio][tabindex="0"]') ??
        active.querySelector<HTMLElement>('[role=radio]:not(:disabled)')
      target?.focus()
    }
    return Component.noop
  }),
)

// Radix's `isTabbingBackOut`: Shift+Tab from a radio takes the root out of the tab order until focus has left the group,
// so the root is not the next stop on the way out. The tab order is read when the browser handles the key, before a
// re-render could apply, so this sets the attribute in the listener itself; the view keeps rendering `0`.
const TabBackOutOfRadioGroup = Mount.makeStream('UiRadioGroupTabBackOut', {}, (node: HTMLElement) =>
  Stream.callback<never>(
    Effect.fnUntraced(function* () {
      const restore = (event: FocusEvent) => {
        if (event.relatedTarget instanceof Node && node.contains(event.relatedTarget)) {
          return
        }
        node.removeEventListener('focusout', restore)
        node.setAttribute('tabindex', '0')
      }
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Tab' || !event.shiftKey || event.target === node || node.getAttribute('tabindex') !== '0') {
          return
        }
        node.setAttribute('tabindex', '-1')
        node.addEventListener('focusout', restore)
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => node.addEventListener('keydown', onKeyDown)),
        () =>
          Effect.sync(() => {
            node.removeEventListener('keydown', onKeyDown)
            node.removeEventListener('focusout', restore)
          }),
      )
    }),
  ),
)

export const RadioGroupProps = Schema.Struct({
  // Controlled when defined (Radix `value`); otherwise the owner holds it (Radix `defaultValue`).
  value: Schema.optional(Schema.String),
  defaultValue: Schema.optional(Schema.String),
  // The kit needs the radios up front: one entry per `RadioGroupItem` drawn.
  items: Schema.Array(Schema.Struct({ value: Schema.String, disabled: Schema.optional(Schema.Boolean) })),
  disabled: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  name: Schema.optional(Schema.String),
})

export const RadioGroupEvents = UiSchema.TaggedEnum({ Picked: { value: Schema.String } })

// Radix's RadioGroup keeps its own value when uncontrolled; the kit's is controlled. This owner holds it.
// Call: `RadioGroup(h, { props: { value, items }, onEmit: { Picked: ({ value }) => ... }, view: (radioGroup) => RadioGroupRoot(h, radioGroup, { class }).children(items.map(...RadioGroupItem(h, radioGroup, { value }))) })`.
export const RadioGroup = Html.component({
  name: 'UiRadioGroup',
  props: RadioGroupProps,
  model: Schema.Struct({ value: Schema.NullOr(Schema.String) }),
  message: RadioGroupMessage,
  events: RadioGroupEvents,
  restore: false,
}).make({
  init: ({ props }) => ({ value: props.defaultValue ?? null }),
  update: {
    PickedRadio: ($, { value }) =>
      $.props.value === undefined
        ? $.evolve({ value }).emit(RadioGroupEvents.Picked({ value }))
        : $.emit(RadioGroupEvents.Picked({ value })),
    EnteredRadioGroup: ($) => $.run(ForwardRadioGroupFocus.make()),
  },
  parts: (p, model) => {
    // Radix's roving group takes no tab stop for itself while it has no radio to hand focus to.
    const tabStop = p.props.disabled !== true && p.props.items.some((item) => item.disabled !== true)
    return p.child(KitRadioGroup, {
      props: {
        value: p.props.value ?? model.value,
        items: p.props.items,
        disabled: p.props.disabled,
        required: p.props.required,
        name: p.props.name,
      },
      onEmit: { Picked: ({ value }) => RadioGroupMessage.PickedRadio({ value }) },
      parts: (radioGroup) => ({
        ...radioGroup,
        // Focus arriving from outside the group lands on the root (tabindex 0, as Radix's roving group has) and moves on to a radio.
        entry: p.part('div', (b) =>
          b
            .attr('tabindex', tabStop ? '0' : '-1')
            .on('focusin', ({ within }) => (within ? undefined : RadioGroupMessage.EnteredRadioGroup()))
            .onMount(TabBackOutOfRadioGroup()),
        ),
      }),
    })
  },
})

type RadioGroupParts = Parameters<Parameters<typeof RadioGroup>[1]['view']>[0]

// `<RadioGroup className>`: the `radiogroup` div.
export const RadioGroupRoot = <Msg>(h: Html.H<Msg>, radioGroup: RadioGroupParts, options?: { readonly class?: string | undefined }) =>
  radioGroup.entry(
    radioGroup.root(
    h.div
      .attrs({ 'data-slot': 'radio-group', dir: 'ltr', 'data-disabled': radioGroup.disabled ? '' : undefined })
      .class(cn('grid gap-3', options?.class)),
    ),
  )

// `<RadioGroupItem value id className>`: the radio button with its indicator (drawn only while checked, as Radix does).
export const RadioGroupItem = <Msg>(
  h: Html.H<Msg>,
  radioGroup: RadioGroupParts,
  options: {
    readonly value: string
    readonly id?: string | undefined
    readonly class?: string | undefined
  },
) => {
  const checked = radioGroup.value === options.value
  const state = checked ? 'checked' : 'unchecked'
  return radioGroup
    .radio({
      element: h.button
        .attrs({ 'data-slot': 'radio-group-item', 'data-state': state, value: options.value, id: options.id })
        .class(
          cn(
            'border-input text-primary focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 aspect-square size-4 shrink-0 rounded-none border shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50',
            options.class,
          ),
        ),
      value: options.value,
    })
    .children(
      radioGroup
        .indicator({
          element: h.span
            .attrs({ 'data-slot': 'radio-group-indicator', 'data-state': state })
            .class('relative flex items-center justify-center'),
          value: options.value,
        })
        ?.children(
          Icon(h, 'Square', Square, {
            class: 'fill-primary stroke-primary absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2',
          }),
        ),
    )
}
