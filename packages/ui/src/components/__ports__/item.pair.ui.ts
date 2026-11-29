import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Inbox } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from '../item.ui'

const variants = ['default', 'destructive', 'outline', 'secondary', 'ghost', 'muted'] as const

export const ItemPairDemo = Html.component({
  name: 'ItemPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex w-[420px] flex-col gap-4 p-4').children(
      ItemGroup(h).children(
        variants.flatMap((variant) => [
          Item(h, { variant }).key(variant).children(
            ItemMedia(h, { variant: 'icon' }).children(Icon(h, 'Inbox', Inbox)),
            ItemContent(h).children(ItemTitle(h).children(variant), ItemDescription(h).children('A description of the item.')),
            ItemActions(h).children(Button(h, { size: 'sm', variant: 'outline' }).children('Open')),
          ),
          ItemSeparator(h).key(`${variant}-separator`),
        ]),
      ),
      Item(h, { size: 'sm', element: h.a.attr('href', '#') }).children(ItemContent(h).children(ItemTitle(h).children('As link'))),
      Item(h, { size: 'lg' }).children(ItemMedia(h, { variant: 'image' }).children(h.img.attrs({ src: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', alt: '' }))),
    ),
})
