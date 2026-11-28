import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Checkbox } from '../checkbox.ui'

const CheckboxPairMessage = UiSchema.TaggedEnum({
  ToggledFirst: { checked: Schema.Boolean },
  ToggledSecond: { checked: Schema.Boolean },
})

export const CheckboxPairDemo = Html.component({
  name: 'CheckboxPairDemo',
  model: Schema.Struct({ first: Schema.Boolean, second: Schema.Boolean }),
  message: CheckboxPairMessage,
}).make({
  init: () => ({ first: false, second: true }),
  update: {
    ToggledFirst: ($, { checked }) => $.evolve({ first: checked }),
    ToggledSecond: ($, { checked }) => $.evolve({ second: checked }),
  },
  view: (h, model) =>
    h.div.class('flex flex-col gap-3 p-4').children(
      h.div.class('flex items-center gap-2').children(
        Checkbox(h, {
          key: 'first',
          id: 'pair-checkbox-first',
          checked: model.first,
          onCheckedChange: (checked) => CheckboxPairMessage.ToggledFirst({ checked }),
        }),
        h.label.attr('for', 'pair-checkbox-first').children('Accept terms'),
      ),
      h.div.class('flex items-center gap-2').children(
        Checkbox(h, {
          key: 'second',
          id: 'pair-checkbox-second',
          checked: model.second,
          onCheckedChange: (checked) => CheckboxPairMessage.ToggledSecond({ checked }),
        }),
        h.label.attr('for', 'pair-checkbox-second').children('Remember me'),
      ),
      h.div.class('flex items-center gap-2').children(
        Checkbox(h, { key: 'mixed', checked: 'indeterminate', ariaLabel: 'Mixed' }),
        Checkbox(h, { key: 'disabled-off', checked: false, disabled: true, ariaLabel: 'Disabled off' }),
        Checkbox(h, { key: 'disabled-on', checked: true, disabled: true, ariaLabel: 'Disabled on' }),
      ),
    ),
})
