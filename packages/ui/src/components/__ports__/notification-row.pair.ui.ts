import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { NotificationRow } from '../notifications/NotificationRow.ui'
import type { NotificationRowProps } from '../notifications/NotificationRow'

export type PairNotification = Omit<NotificationRowProps, 'onSelect' | 'onHover'>

export const PAIR_NOTIFICATIONS: ReadonlyArray<PairNotification> = [
  {
    id: 'n1',
    kind: 'approval',
    actorName: null,
    actorAvatarUrl: null,
    action: 'Needs your approval',
    subject: 'Run migrations',
    taskName: 'Billing rollout',
    detail: 'Bash: bun run db:migrations:generate',
    age: '2m',
    focused: false,
  },
  {
    id: 'n2',
    kind: 'artifact_comment',
    actorName: 'Ada Lovelace',
    actorAvatarUrl: null,
    action: 'commented on the plan',
    subject: 'Plan: billing rollout',
    taskName: 'Billing rollout',
    detail: 'Can we split this into two phases?',
    age: '1h',
    focused: true,
  },
  {
    id: 'n3',
    kind: 'ready_for_input',
    actorName: null,
    actorAvatarUrl: null,
    action: 'Ready for input',
    subject: 'Session 4',
    taskName: null,
    detail: null,
    age: '3h',
    focused: false,
  },
  {
    id: 'n4',
    kind: 'session_failed',
    actorName: null,
    actorAvatarUrl: null,
    action: 'Session failed',
    subject: 'Session 2',
    taskName: 'Kanban polish',
    detail: null,
    age: '1d',
    focused: false,
  },
  {
    id: 'n5',
    kind: 'workspace_setup_failed',
    actorName: null,
    actorAvatarUrl: null,
    action: 'Workspace setup failed',
    subject: 'Host mac-mini',
    taskName: null,
    detail: 'git clone exited with code 128',
    age: '2d',
    focused: false,
  },
  {
    id: 'n6',
    kind: 'prompt_invite',
    actorName: 'Grace Hopper',
    actorAvatarUrl: null,
    action: 'invited you to a prompt',
    subject: 'Release notes',
    taskName: null,
    detail: null,
    age: '3d',
    focused: false,
  },
  {
    id: 'n7',
    kind: 'thread_reply',
    actorName: 'Alan Turing',
    actorAvatarUrl: null,
    action: 'replied to your comment',
    subject: 'Design doc',
    taskName: 'Notifications',
    detail: 'Agreed, shipping it.',
    age: '4d',
    focused: false,
  },
  {
    id: 'n8',
    kind: 'diff_comment',
    actorName: 'Margaret Hamilton',
    actorAvatarUrl: null,
    action: 'commented on a diff',
    subject: 'src/index.ts',
    taskName: 'Notifications',
    detail: null,
    age: '5d',
    focused: false,
  },
]

const NotificationRowPairMessage = UiSchema.TaggedEnum({
  SelectedNotification: { id: Schema.String },
  HoveredNotification: { id: Schema.String },
})

export const NotificationRowPairDemo = Html.component({
  name: 'NotificationRowPairDemo',
  props: Schema.Struct({ rows: opaque<ReadonlyArray<PairNotification>>() }),
  model: Schema.Struct({ selected: Schema.NullOr(Schema.String), hovered: Schema.NullOr(Schema.String) }),
  message: NotificationRowPairMessage,
}).make({
  init: () => ({ selected: null, hovered: null }),
  update: {
    SelectedNotification: ($, { id }) => $.evolve({ selected: id }),
    HoveredNotification: ($, { id }) => $.evolve({ hovered: id }),
  },
  view: (h) =>
    h.div
      .class('w-96 border border-border bg-background')
      .attrs({ role: 'listbox' })
      .children(
        h.props.rows.map((row) =>
          NotificationRow(h, {
            ...row,
            onSelect: NotificationRowPairMessage.SelectedNotification({ id: row.id }),
            onHover: NotificationRowPairMessage.HoveredNotification({ id: row.id }),
          }).key(row.id),
        ),
      ),
})
