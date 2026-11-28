import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ToggleGroup, ToggleGroupItem, ToggleGroupRoot } from '../toggle-group.ui'

const ToggleGroupPairMessage = UiSchema.TaggedEnum({
  ToggledRange: { value: Schema.Array(Schema.String) },
  ToggledStyle: { value: Schema.Array(Schema.String) },
})

const ranges = [{ value: '7' }, { value: '30' }, { value: '90' }]
const styles = [{ value: 'bold' }, { value: 'italic' }, { value: 'underline', disabled: true }]

export const ToggleGroupPairDemo = Html.component({
  name: 'ToggleGroupPairDemo',
  model: Schema.Struct({ range: Schema.String, style: Schema.Array(Schema.String) }),
  message: ToggleGroupPairMessage,
}).make({
  init: () => ({ range: '30', style: ['bold'] }),
  update: {
    ToggledRange: ($, { value }) => $.evolve({ range: value[0] ?? '' }),
    ToggledStyle: ($, { value }) => $.evolve({ style: value }),
  },
  view: (h, model) =>
    h.div.class('flex flex-col gap-4 p-4').children(
      ToggleGroup(h, {
        key: 'range',
        props: { type: 'single', value: model.range, items: ranges, variant: 'outline', size: 'sm' },
        onEmit: { Toggled: ({ value }) => ToggleGroupPairMessage.ToggledRange({ value }) },
        view: (toggleGroup) =>
          ToggleGroupRoot(h, toggleGroup, { class: 'text-xs' }).attr('aria-label', 'Range').children(
            ranges.map(({ value }) =>
              ToggleGroupItem(h, toggleGroup, { value }).attr('aria-label', `${value} days`).children(`${value}d`),
            ),
          ),
      }),
      ToggleGroup(h, {
        key: 'style',
        props: { type: 'multiple', value: model.style, items: styles, spacing: 2 },
        onEmit: { Toggled: ({ value }) => ToggleGroupPairMessage.ToggledStyle({ value }) },
        view: (toggleGroup) =>
          ToggleGroupRoot(h, toggleGroup).children(
            styles.map(({ value }) => ToggleGroupItem(h, toggleGroup, { value }).children(value)),
          ),
      }),
    ),
})
