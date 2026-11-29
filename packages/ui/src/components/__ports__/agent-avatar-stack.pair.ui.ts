import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { AgentAvatarStack } from '../agent-avatar-stack.ui'

export const AGENT_AVATAR_PAIR_IMAGE =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' fill='%2310b981'/><circle cx='32' cy='26' r='12' fill='white'/><rect x='14' y='42' width='36' height='16' rx='8' fill='white'/></svg>"

export const AgentAvatarStackPairDemo = Html.component({
  name: 'AgentAvatarStackPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex items-center gap-6 p-8').children(
      AgentAvatarStack(h, {
        key: 'tooltip',
        authorDisplayName: 'Ada Lovelace',
        authorAvatarUrl: AGENT_AVATAR_PAIR_IMAGE,
        authorFallbackId: 'user_ada',
        avatarClass: 'size-5',
      }),
      AgentAvatarStack(h, {
        key: 'no-name',
        authorFallbackId: 'user_grace',
        avatarClass: 'size-4',
        withTooltip: false,
      }),
      AgentAvatarStack(h, {
        key: 'broken',
        authorDisplayName: 'Linus Torvalds',
        authorAvatarUrl: 'data:image/png;base64,broken',
        authorFallbackId: 'user_linus',
        avatarClass: 'size-5',
        withTooltip: false,
      }),
    ),
})
