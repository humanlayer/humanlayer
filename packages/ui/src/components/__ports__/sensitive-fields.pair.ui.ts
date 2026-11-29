import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SensitiveInput } from '../sensitive-input.ui'
import { SensitiveTextarea } from '../sensitive-textarea.ui'

export const SensitiveFieldsPairDemo = Html.component({
  name: 'SensitiveFieldsPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div
      .class('flex w-80 flex-col gap-3 p-4')
      .children(
        SensitiveInput(h).attr('placeholder', 'API key'),
        SensitiveInput(h, { type: 'password', class: 'font-bold' }).attr('placeholder', 'Password'),
        SensitiveInput(h).disabled(true).attr('placeholder', 'Disabled'),
        SensitiveTextarea(h).attr('placeholder', 'Prompt'),
        SensitiveTextarea(h, { class: 'min-h-24' }).attr('placeholder', 'Tall prompt'),
      ),
})
