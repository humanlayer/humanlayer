import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CommandToken } from '../command-token.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const CommandTokenDemo = Html.component({
  name: 'CommandTokenDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => h.p.children('Run ', CommandToken(h).children('/clear'), ' now'),
})
