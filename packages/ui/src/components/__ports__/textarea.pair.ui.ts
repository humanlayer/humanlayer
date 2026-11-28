import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Textarea } from '../textarea.ui'

export const TextareaPairDemo = Html.component({
  name: 'TextareaPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.class('flex w-80 flex-col gap-3 p-4').children(
    Textarea(h).attr('placeholder', 'Placeholder'),
    Textarea(h).value('Some text'),
    Textarea(h).disabled(true).attr('placeholder', 'Disabled'),
    Textarea(h).attr('aria-invalid', 'true').attr('placeholder', 'Invalid'),),
})
