import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { KanbanBoard, KanbanCard, KanbanColumn } from '../kanban/KanbanBoard.ui'
import type { KanbanColumns } from '../kanban/types'

// A fixed clock keeps the age labels and the "old" styling the same in every shot.
const NOW = Date.now()
const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE

export const PAIR_KANBAN_COLUMNS: KanbanColumns = [
  {
    id: 'todo',
    title: 'Todo / Draft',
    cards: [
      {
        id: 'c1',
        title: 'Add OAuth2 support for GitHub',
        ageTimestampMs: NOW - 5 * MINUTE,
        ownerInitials: 'DW',
        isDraft: true,
        workflowLabel: { name: 'rpi:todo', title: 'todo' },
        status: 'running',
      },
      {
        id: 'c2',
        title: 'Improve error handling and make sure that very long task names wrap across several lines in the card',
        ownerInitials: 'KH',
        owners: [{ initials: 'KH' }, { initials: 'JM' }, { initials: 'AC' }, { initials: 'DW' }, { initials: 'XY' }],
        workflowLabel: { name: 'rpi:research', title: 'research' },
        status: 'needs_approval',
        isUnread: true,
      },
    ],
  },
  {
    id: 'doing',
    title: 'Implementation',
    cards: [
      {
        id: 'c3',
        title: 'mercury.workflows.checkbooks.reconciliation.pipeline.with.no.break.opportunities',
        ageTimestampMs: NOW - 20 * DAY,
        ownerInitials: 'JM',
        workflowLabel: { name: 'rpi:implementation', title: 'implementation' },
        status: 'failed',
        commentCount: 2,
        commenters: [{ name: 'A', avatarUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }],
      },
      {
        id: 'c4',
        title: 'Plan the migration',
        ageTimestampMs: NOW - 3 * 60 * MINUTE,
        ownerInitials: 'AC',
        workflowLabel: { name: 'rpi:plan', title: 'plan' },
        status: 'pending',
      },
      {
        id: 'c5',
        title: 'Next step available',
        ageTimestampMs: NOW - 2 * DAY,
        ownerInitials: 'AC',
        workflowLabel: { name: 'rpi:design', title: 'design' },
        status: 'has_next_step',
      },
    ],
  },
]

const KanbanPairMessage = UiSchema.TaggedEnum({
  PickedCardAction: { action: Schema.String, taskId: Schema.String },
  ClickedCard: { taskId: Schema.String },
})

const picked = (action: string) => (taskId: string) => KanbanPairMessage.PickedCardAction({ action, taskId })

export const KanbanPairDemo = Html.component({
  name: 'KanbanPairDemo',
  props: Schema.Struct({
    columns: opaque<KanbanColumns>(),
    focusedId: Schema.optional(Schema.String),
    withMenu: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ last: Schema.String }),
  message: KanbanPairMessage,
}).make({
  init: () => ({ last: '' }),
  update: {
    PickedCardAction: ($, { action, taskId }) => $.evolve({ last: `${action}:${taskId}` }),
    ClickedCard: ($, { taskId }) => $.evolve({ last: `click:${taskId}` }),
  },
  view: (h) => {
    const withMenu = h.props.withMenu === true
    return h.div
      .class('h-screen')
      .children(
        KanbanBoard(h).children(
          h.props.columns.map((column) =>
            KanbanColumn(h, { title: column.title, count: column.cards.length })
              .key(column.id)
              .children(
                column.cards.map((card) =>
                  KanbanCard(h, {
                    card,
                    isFocused: card.id === h.props.focusedId,
                    onClick: KanbanPairMessage.ClickedCard({ taskId: card.id }),
                    onCreateSession: withMenu ? picked('create') : null,
                    onForceArchiveTask: withMenu ? picked('force-archive') : null,
                    onForceRenameTask: null,
                    onArchiveTask: withMenu ? picked('archive') : undefined,
                    onCopyTaskUrl: withMenu ? picked('copy') : undefined,
                  }),
                ),
              ),
          ),
        ),
      )
  },
})
