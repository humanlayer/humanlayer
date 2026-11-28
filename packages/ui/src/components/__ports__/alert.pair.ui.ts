import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Alert, AlertDescription, AlertTitle } from '../alert.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const AlertDemo = Html.component({
  name: 'AlertDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => h.div.class('flex w-96 flex-col gap-4').children(
      Alert(h).children(AlertTitle(h).children('Default'), AlertDescription(h).children('Default description')),
      Alert(h, { variant: 'destructive' }).children(
        AlertTitle(h).children('Destructive'),
        AlertDescription(h).children('Destructive description'),
      ),
      Alert(h, { variant: 'warning' }).children(
        AlertTitle(h).children('Warning'),
        AlertDescription(h).children('Warning description'),
      ),
    ),
})
