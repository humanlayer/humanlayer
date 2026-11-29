import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { NotificationToast } from '../notifications/NotificationToast.ui'
import type { NotificationRowKind } from '../notifications/NotificationRow'

const NotificationToastDemoMessage = UiSchema.TaggedEnum({ ClickedOpen: {}, ClickedShowAll: {}, ClickedClose: {} })

const NotificationToastDemoKind = Schema.Literals([
  'approval',
  'ready_for_input',
  'session_failed',
  'workspace_setup_failed',
  'prompt_invite',
  'artifact_comment',
  'thread_reply',
  'diff_comment',
])

export const NotificationToastPairDemo = Html.component({
  name: 'NotificationToastPairDemo',
  props: Schema.Struct({
    kind: NotificationToastDemoKind,
    headline: Schema.String,
    subject: Schema.String,
    moreCount: Schema.Number,
    shortcut: Schema.String,
  }),
  model: Schema.Struct({}),
  message: NotificationToastDemoMessage,
}).make({
  init: () => ({}),
  update: { ClickedOpen: ($) => $.model, ClickedShowAll: ($) => $.model, ClickedClose: ($) => $.model },
  view: (h) =>
    NotificationToast(h, {
      kind: h.props.kind satisfies NotificationRowKind,
      headline: h.props.headline,
      subject: h.props.subject,
      moreCount: h.props.moreCount,
      shortcut: h.props.shortcut,
      onOpen: NotificationToastDemoMessage.ClickedOpen(),
      onShowAll: NotificationToastDemoMessage.ClickedShowAll(),
      onClose: NotificationToastDemoMessage.ClickedClose(),
    }),
})
