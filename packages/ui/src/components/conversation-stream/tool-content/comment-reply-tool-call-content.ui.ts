import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { ToolCallContentProps } from '../types'
import { getApprovalStatusColor, truncateText } from '../utils/formatters'

export interface CommentReplyToolInput {
  artifact_filename: string
  comment_id: string
  content: string
}

export const CommentReplyToolCallContent = <Msg>(
  h: Html.H<Msg>,
  input: ToolCallContentProps<CommentReplyToolInput>,
) => {
  const { toolInput, approvalStatus, isFocused, isGroupItem } = input
  const label = `CommentReply: ${toolInput.artifact_filename}`
  const firstLine = toolInput.content?.split('\n')[0]
  const preview = firstLine ? truncateText(firstLine, 50) : null
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor

  return h.div
    .class('space-y-2')
    .children(
      h.div
        .class('flex items-start justify-between')
        .children(
          h.div
            .class('flex-1')
            .children(
              h.div
                .class('flex items-baseline gap-2')
                .children(h.span.class(`text-sm font-semibold ${statusColor || ''}`).children(label)),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      preview
        ? h.div
            .class('text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class('text-muted-foreground/50').children('⎿'),
              h.span.children(
                preview,
                h.span
                  .class(`text-sm text-muted-foreground/50 ml-2 ${isFocused ? '' : 'invisible'}`)
                  .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
              ),
            )
        : null,
    )
}
