import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { Skeleton } from '../skeleton.ui'

export const SkeletonPairDemo = Html.component({
  name: 'SkeletonPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.class('flex flex-col gap-2 p-4').children(
    Skeleton(h, { class: 'h-4 w-64' }),
    Skeleton(h, { class: 'h-4 w-48' }),
    Skeleton(h, { class: 'size-12 rounded-full' }),),
})
