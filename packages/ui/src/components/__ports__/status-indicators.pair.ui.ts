import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { renderSessionStatusIndicator, renderTaskStatusIndicator, UnreadBullet } from '../sidebar/status-indicators.ui'
import type { TaskStatus } from '../sidebar/types'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const taskStatuses: ReadonlyArray<TaskStatus> = [
  'needs_approval',
  'failed',
  'lost',
  'running',
  'pending',
  'interrupt_requested',
  'has_next_step',
  'idle',
]
export const sessionStatuses = [
  'running',
  'interrupt_requested',
  'needs_approval',
  'failed',
  'lost',
  'waiting_for_usage_limit',
  'launching',
  'resuming',
  'idle',
] as const

export const StatusIndicatorsDemo = Html.component({
  name: 'StatusIndicatorsDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) =>
    h.div.class('flex flex-col gap-3 p-4').children(
      h.div
        .class('flex items-center gap-3')
        .children(
          UnreadBullet(h),
          taskStatuses.map((status) => h.span.key(`task-${status}`).children(renderTaskStatusIndicator(h, status))),
        ),
      h.div
        .class('flex items-center gap-3')
        .children(
          sessionStatuses.map((status) =>
            h.span.key(`session-${status}`).children(renderSessionStatusIndicator(h, status)),
          ),
        ),
    ),
})
