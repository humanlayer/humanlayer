import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../card.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const CardDemo = Html.component({
  name: 'CardDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => Card(h, { class: 'w-96' }).children(
      CardHeader(h).children(
        CardTitle(h).children('Title'),
        CardDescription(h).children('Description text'),
        CardAction(h).children('Act'),
      ),
      CardContent(h).children('Content'),
      CardFooter(h).children('Footer'),
    ),
})
