import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Zap } from 'lucide'

import { Icon } from '../../effect-ui/icon'

import { Button } from '../button.ui'

export const ButtonPairDemo = Html.component({
  name: 'ButtonPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.class('flex flex-wrap items-center gap-2 p-4').children(
    Button(h, { variant: 'default' }).children('Default'),
    Button(h, { variant: 'destructive' }).children('Destructive'),
    Button(h, { variant: 'outline' }).children('Outline'),
    Button(h, { variant: 'secondary' }).children('Secondary'),
    Button(h, { variant: 'ghost' }).children('Ghost'),
    Button(h, { variant: 'link' }).children('Link'),
    Button(h, { variant: 'loud-success-cta' }).children('Success'),
    Button(h, { size: 'xs' }).children('Xs'),
    Button(h, { size: 'sm' }).children('Sm'),
    Button(h, { size: 'lg' }).children('Lg'),
    Button(h, { size: 'icon' }).children(Icon(h, 'Zap', Zap, { class: 'size-4' })),
    Button(h, { variant: 'outline' }).children(Icon(h, 'Zap', Zap), 'With icon'),
    Button(h, { class: 'w-40' }).disabled(true).children('Disabled'),
    Button(h, { element: h.a.attr('href', '#link') }).children('As link'),),
})
