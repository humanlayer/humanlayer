import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Input } from '../input.ui'

export const InputPairDemo = Html.component({
  name: 'InputPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.class('flex w-80 flex-col gap-3 p-4').children(
    Input(h).attr('placeholder', 'Placeholder'),
    Input(h, { type: 'text' }).attr('value', 'With value'),
    Input(h, { type: 'password' }).attr('placeholder', 'Password'),
    Input(h).disabled(true).attr('placeholder', 'Disabled'),
    Input(h).attr('aria-invalid', 'true').attr('placeholder', 'Invalid'),
    Input(h, { type: 'file' }),),
})
