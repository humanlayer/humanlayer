import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SyncGridAnimation } from '../sync-grid-animation.ui'

// Paused through a class so both sides shoot the same frame; the negative delays still place each cell.
const PAUSED = '[&>*]:[animation-play-state:paused]'

export const SyncGridAnimationPairDemo = Html.component({
  name: 'SyncGridAnimationPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex flex-wrap items-end gap-8 p-4').children(
      SyncGridAnimation(h, { variant: 'fill', size: 'xl', class: PAUSED }),
      SyncGridAnimation(h, { variant: 'snake', size: 'xl', class: PAUSED }),
      SyncGridAnimation(h, { variant: 'ring', size: 'xl', class: PAUSED }),
      SyncGridAnimation(h, { variant: 'snake', size: 'xs', class: PAUSED }),
      SyncGridAnimation(h, { variant: 'snake', size: 'sm', class: PAUSED }),
      SyncGridAnimation(h, { variant: 'snake', size: 'md', class: PAUSED }),
      SyncGridAnimation(h, { variant: 'snake', size: 'lg', class: PAUSED }),
      SyncGridAnimation(h, { variant: 'snake', size: 'xl', gridSize: 5, speed: 200, class: `text-muted-foreground ${PAUSED}` }),
      SyncGridAnimation(h, { variant: 'ring', size: 'xl', gridSize: 4, class: PAUSED, style: { gap: '4%' } }),
    ),
})
