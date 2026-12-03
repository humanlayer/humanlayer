import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ToggleGroup as KitToggleGroup } from '@effect/ui-kit/ToggleGroup'
import { Schema } from 'effect'

import { cn } from '../lib/utils'
import { toggleVariants } from './toggle.ui'

const ToggleGroupMessage = UiSchema.TaggedEnum({
  ToggledItem: { value: Schema.Array(Schema.String) },
})

const Variant = Schema.Literals(['default', 'outline'])
const Size = Schema.Literals(['default', 'sm', 'lg'])

export const ToggleGroupProps = Schema.Struct({
  type: Schema.Literals(['single', 'multiple']),
  // Radix `value`: a string for `single` ('' is none), an array for `multiple`. Controlled when defined.
  value: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  defaultValue: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  // The kit needs the items up front: one entry per `ToggleGroupItem` drawn.
  items: Schema.Array(Schema.Struct({ value: Schema.String, disabled: Schema.optional(Schema.Boolean) })),
  disabled: Schema.optional(Schema.Boolean),
  variant: Schema.optional(Variant),
  size: Schema.optional(Size),
  spacing: Schema.optional(Schema.Number),
})

// `single` reports `[value]` or `[]` (Radix's `''`); `multiple` reports the whole list.
export const ToggleGroupEvents = UiSchema.TaggedEnum({ Toggled: { value: Schema.Array(Schema.String) } })

const pressedOf = (value: string | ReadonlyArray<string> | undefined): ReadonlyArray<string> | undefined => {
  if (value === undefined) {
    return undefined
  }
  if (typeof value === 'string') {
    return value === '' ? [] : [value]
  }
  return value
}

// Radix's ToggleGroup keeps its own value when uncontrolled; the kit's is controlled. This owner holds it.
// Call: `ToggleGroup(h, { props: { type: 'single', value, items }, onEmit: { Toggled: ({ value }) => ... }, view: (toggleGroup) => ToggleGroupRoot(h, toggleGroup, { class }).children(items.map(...ToggleGroupItem(h, toggleGroup, { value }).children(...))) })`.
export const ToggleGroup = Html.component({
  name: 'UiToggleGroup',
  props: ToggleGroupProps,
  model: Schema.Struct({ value: Schema.Array(Schema.String) }),
  message: ToggleGroupMessage,
  events: ToggleGroupEvents,
  restore: false,
}).make({
  init: ({ props }) => ({ value: pressedOf(props.defaultValue) ?? [] }),
  update: {
    ToggledItem: ($, { value }) =>
      $.props.value === undefined
        ? $.evolve({ value }).emit(ToggleGroupEvents.Toggled({ value }))
        : $.emit(ToggleGroupEvents.Toggled({ value })),
  },
  parts: (p, model) =>
    p.child(KitToggleGroup, {
      props: {
        value: pressedOf(p.props.value) ?? model.value,
        items: p.props.items,
        disabled: p.props.disabled,
        multiple: p.props.type === 'multiple',
      },
      onEmit: ({ value }) => ToggleGroupMessage.ToggledItem({ value }),
      parts: (toggleGroup) => ({
        ...toggleGroup,
        type: p.props.type,
        variant: p.props.variant,
        size: p.props.size,
        spacing: p.props.spacing ?? 0,
      }),
    }),
})

type ToggleGroupParts = Parameters<Parameters<typeof ToggleGroup>[1]['view']>[0]

// `<ToggleGroup className>`: the `group` div; `--gap` is the spacing, as in the React file.
export const ToggleGroupRoot = <Msg>(h: Html.H<Msg>, toggleGroup: ToggleGroupParts, options?: { readonly class?: string | undefined }) =>
  toggleGroup.root(
    h.div
      .attrs({
        'data-slot': 'toggle-group',
        'data-variant': toggleGroup.variant,
        'data-size': toggleGroup.size,
        'data-spacing': String(toggleGroup.spacing),
        dir: 'ltr',
      })
      .style({ outline: 'none', '--gap': String(toggleGroup.spacing) })
      .class(
        cn(
          'group/toggle-group flex w-fit items-center gap-[--spacing(var(--gap))] rounded-md data-[spacing=default]:data-[variant=outline]:shadow-xs',
          options?.class,
        ),
      ),
  )

// `<ToggleGroupItem value variant size className>`: a toggle button; the group's variant and size win over the item's, as the React context did.
export const ToggleGroupItem = <Msg>(
  h: Html.H<Msg>,
  toggleGroup: ToggleGroupParts,
  options: {
    readonly value: string
    readonly variant?: 'default' | 'outline' | undefined
    readonly size?: 'default' | 'sm' | 'lg' | undefined
    readonly class?: string | undefined
  },
) => {
  const variant = toggleGroup.variant || options.variant
  const size = toggleGroup.size || options.size
  const pressed = toggleGroup.value.includes(options.value)
  const single = toggleGroup.type === 'single'
  return toggleGroup
    .item({
      element: h.button
        .attrs({
          'data-slot': 'toggle-group-item',
          'data-variant': variant,
          'data-size': size,
          'data-spacing': String(toggleGroup.spacing),
        })
        .class(
          cn(
            toggleVariants({ variant, size }),
            'w-auto min-w-0 shrink-0 px-3 focus:z-10 focus-visible:z-10',
            'data-[spacing=0]:rounded-none data-[spacing=0]:shadow-none data-[spacing=0]:first:rounded-l-md data-[spacing=0]:last:rounded-r-md data-[spacing=0]:data-[variant=outline]:border-l-0 data-[spacing=0]:data-[variant=outline]:first:border-l',
            options.class,
          ),
        ),
      value: options.value,
    })
    .attrs({
      'data-state': pressed ? 'on' : 'off',
      'data-orientation': toggleGroup.orientation,
      // Radix's single-select items are radios.
      role: single ? 'radio' : undefined,
      'aria-checked': single ? String(pressed) : undefined,
      'aria-pressed': single ? undefined : String(pressed),
    })
}
