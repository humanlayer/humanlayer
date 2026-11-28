import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { RadioGroup, RadioGroupItem, RadioGroupRoot } from '../radio-group.ui'

const RadioGroupPairMessage = UiSchema.TaggedEnum({ PickedMode: { value: Schema.String } })

const items = [{ value: 'auto' }, { value: 'electric' }, { value: 'query', disabled: true }]

export const RadioGroupPairDemo = Html.component({
  name: 'RadioGroupPairDemo',
  model: Schema.Struct({ mode: Schema.String }),
  message: RadioGroupPairMessage,
}).make({
  init: () => ({ mode: 'auto' }),
  update: { PickedMode: ($, { value }) => $.evolve({ mode: value }) },
  view: (h, model) =>
    h.div.class('p-4').children(
      RadioGroup(h, {
        props: { value: model.mode, items },
        onEmit: { Picked: ({ value }) => RadioGroupPairMessage.PickedMode({ value }) },
        view: (radioGroup) =>
          RadioGroupRoot(h, radioGroup).children(
            items.map(({ value }) =>
              h.div.key(value).class('flex items-center gap-2').children(
                RadioGroupItem(h, radioGroup, { value, id: `pair-radio-${value}` }),
                h.label.attr('for', `pair-radio-${value}`).children(value),
              ),
            ),
          ),
      }),
    ),
})
