import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { GitHubPushCardState } from '../conversation-stream/github-push-card'
import { GitHubPushCard } from '../conversation-stream/github-push-card.ui'
import { opaque } from '../../effect-ui/opaque'

const Message = UiSchema.TaggedEnum({ ClickedConnect: {}, ClickedLater: {}, ClickedOpenGitHubTab: {} })

export const GitHubPushCardDemo = Html.component({
  name: 'GitHubPushCardDemo',
  props: Schema.Struct({ state: opaque<GitHubPushCardState>() }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { ClickedConnect: ($) => $.model, ClickedLater: ($) => $.model, ClickedOpenGitHubTab: ($) => $.model },
  view: (h) =>
    GitHubPushCard(h, {
      state: h.props.state,
      onConnect: Message.ClickedConnect(),
      onLater: Message.ClickedLater(),
      onOpenGitHubTab: Message.ClickedOpenGitHubTab(),
    }),
})
