import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Card, CardContent } from '../card.ui'
import { LoadingStatusBar } from '../loading-status-bar.ui'

export const LoadingStatusBarDemo = Html.component({
  name: 'LoadingStatusBarDemo',
  props: Schema.Struct({ custom: Schema.optional(Schema.Boolean), plain: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Card(h, { class: 'relative w-80 h-48' }).children(
      CardContent(h, { class: 'p-4' }).children(
        h.div
          .class('space-y-2')
          .children(
            h.div.class('h-3 w-3/4 bg-muted rounded'),
            h.div.class('h-3 w-1/2 bg-muted rounded'),
            h.div.class('h-3 w-2/3 bg-muted rounded'),
          ),
      ),
      h.props.plain === true
        ? LoadingStatusBar(h, { class: 'bg-transparent' }).children('Working')
        : LoadingStatusBar(h).children(
            h.div
              .class('flex items-center gap-2')
              .children(h.div.class('w-2 h-2 bg-primary rounded-full animate-pulse'), h.span.children('Processing request...')),
          ),
    ),
})
