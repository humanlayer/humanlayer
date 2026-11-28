import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Zap } from 'lucide'

import { Icon } from '../../effect-ui/icon'

import { Badge } from '../badge.ui'

export const BadgePairDemo = Html.component({
  name: 'BadgePairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.class('flex flex-wrap items-center gap-2 p-4').children(
    Badge(h, {}).children('Default'),
    Badge(h, { variant: 'secondary' }).children('Secondary'),
    Badge(h, { variant: 'destructive' }).children('Destructive'),
    Badge(h, { variant: 'outline' }).children('Outline'),
    Badge(h, { variant: 'outline', element: h.span.attr('tabindex', '0') }).children(Icon(h, 'Zap', Zap), 'Icon'),),
})
