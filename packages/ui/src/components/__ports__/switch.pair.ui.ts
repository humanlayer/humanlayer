import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Switch } from '../switch.ui'

const SwitchPairMessage = UiSchema.TaggedEnum({
  ToggledFirst: { checked: Schema.Boolean },
  ToggledSecond: { checked: Schema.Boolean },
})

export const SwitchPairDemo = Html.component({
  name: 'SwitchPairDemo',
  model: Schema.Struct({ first: Schema.Boolean, second: Schema.Boolean }),
  message: SwitchPairMessage,
}).make({
  init: () => ({ first: false, second: true }),
  update: {
    ToggledFirst: ($, { checked }) => $.evolve({ first: checked }),
    ToggledSecond: ($, { checked }) => $.evolve({ second: checked }),
  },
  view: (h, model) =>
    h.div.class('flex flex-col gap-3 p-4').children(
      h.div.class('flex items-center gap-2').children(
        Switch(h, {
          checked: model.first,
          onCheckedChange: (checked) => SwitchPairMessage.ToggledFirst({ checked }),
        }).attr('id', 'pair-switch-first'),
        h.label.attr('for', 'pair-switch-first').children('Notifications'),
      ),
      h.div.class('flex items-center gap-2').children(
        Switch(h, {
          checked: model.second,
          onCheckedChange: (checked) => SwitchPairMessage.ToggledSecond({ checked }),
        }).attr('id', 'pair-switch-second'),
        h.label.attr('for', 'pair-switch-second').children('Auto update'),
      ),
      h.div.class('flex items-center gap-2').children(
        Switch(h, { checked: false, disabled: true }).attr('aria-label', 'Disabled off'),
        Switch(h, { checked: true, disabled: true }).attr('aria-label', 'Disabled on'),
      ),
    ),
})
