import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactReviewRail } from '../../artifact-viewer-v2/comments/ArtifactReviewRail.ui'
import { CommentVisibilityToggle } from '../../artifact-viewer-v2/comments/CommentVisibilityToggle.ui'
import { UnverifiedIdentityBadge } from '../../artifact-viewer-v2/comments/UnverifiedIdentityBadge.ui'

const Message = UiSchema.TaggedEnum({ ClickedInspect: {}, PickedVisibility: { value: Schema.Literals(['open', 'resolved', 'all']) } })


export const ReviewRailPairDemo = Html.component({
  name: 'ReviewRailPairDemo',
  model: Schema.Struct({}),
  message: Message,
  props: Schema.Struct({ variant: Schema.Literals(['threads', 'empty', 'resolved-only']) }),
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const variant = h.props.variant
    return h.div.style({ width: '16rem', height: '10rem' }).children(
      variant === 'empty'
        ? ArtifactReviewRail(h, {})
        : ArtifactReviewRail(h, {
            class: variant === 'resolved-only' ? 'artifact-viewer-v2-review-rail-resolved-only' : undefined,
            children: [h.div.children('First thread'), h.div.children('Second thread')],
          }),
    )
  },
})

export const VisibilityTogglePairDemo = Html.component({
  name: 'VisibilityTogglePairDemo',
  model: Schema.Struct({}),
  message: Message,
  props: Schema.Struct({ value: Schema.Literals(['open', 'resolved', 'all']) }),
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.style({ width: '16rem' }).children(
      CommentVisibilityToggle(h, {
        value: h.props.value,
        onChange: (value) => Message.PickedVisibility({ value }),
      }),
    ),
})

export const UnverifiedBadgePairDemo = Html.component({
  name: 'UnverifiedBadgePairDemo',
  model: Schema.Struct({}),
  message: Message,
  props: Schema.Struct({ inspectable: Schema.Boolean }),
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('p-4').children(
      UnverifiedIdentityBadge(h, { onInspect: h.props.inspectable ? Message.ClickedInspect() : undefined }),
    ),
})
