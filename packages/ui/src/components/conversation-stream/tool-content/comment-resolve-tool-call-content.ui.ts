import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { ToolCallContentProps } from '../types'
import { getApprovalStatusColor, parseMcpTextContent } from '../utils/formatters'

export interface CommentResolveToolInput {
  artifact_filename: string
  comment_ids: string[]
  resolved?: boolean
  deleted?: boolean
}

const resultTextOf = (detail: string, isCompleted: boolean | undefined, toolResultContent: string | undefined) => {
  if (!isCompleted || !toolResultContent) {
    return detail
  }
  const parsed = parseMcpTextContent(toolResultContent)
  if (!parsed) {
    return detail
  }
  if (parsed.includes('Updated')) {
    return `✓ ${detail}`
  }
  if (parsed.includes('error') || parsed.includes('failed')) {
    return `✗ ${parsed.split('\n')[0]}`
  }
  return detail
}

export const CommentResolveToolCallContent = <Msg>(
  h: Html.H<Msg>,
  input: ToolCallContentProps<CommentResolveToolInput>,
) => {
  const { toolInput, approvalStatus, isCompleted, toolResultContent, isGroupItem } = input
  const count = toolInput.comment_ids?.length ?? 0
  const action = toolInput.deleted ? 'Deleted' : 'Resolved'
  const label = `CommentResolve: ${toolInput.artifact_filename}`
  const detail = `${action} ${count} comment${count === 1 ? '' : 's'}`
  const resultText = resultTextOf(detail, isCompleted, toolResultContent)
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
      h.div
        .class('text-sm text-muted-foreground font-mono flex items-start gap-1')
        .children(h.span.class('text-muted-foreground/50').children('⎿'), h.span.children(resultText)),
    )
}
