import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { ToolCallContentProps } from '../types'
import { getApprovalStatusColor, parseMcpTextContent } from '../utils/formatters'

export interface CommentGetToolInput {
  artifact_filename: string
  include_resolved?: boolean
  limit?: number
  offset?: number
}

const summarize = (toolResultContent: string | undefined, isCompleted: boolean | undefined): string | null => {
  if (!isCompleted || !toolResultContent) {
    return null
  }
  const parsed = parseMcpTextContent(toolResultContent)
  if (!parsed) {
    return null
  }
  // Count <comment> tags to determine comment count
  const commentCount = (parsed.match(/<comment\b/g) || []).length
  if (commentCount > 0) {
    return `${commentCount} comment${commentCount === 1 ? '' : 's'}`
  }
  if (parsed.includes('No comments')) {
    return 'No comments'
  }
  return parsed.split('\n')[0] ?? null
}

export const CommentGetToolCallContent = <Msg>(h: Html.H<Msg>, input: ToolCallContentProps<CommentGetToolInput>) => {
  const { toolInput, approvalStatus, isCompleted, toolResultContent, isFocused, isGroupItem } = input
  const label = `CommentGet: ${toolInput.artifact_filename}`
  const resultSummary = summarize(toolResultContent, isCompleted)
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
      resultSummary
        ? h.div
            .class('text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class('text-muted-foreground/50').children('⎿'),
              h.span.children(
                resultSummary,
                Boolean(isFocused && toolResultContent) &&
                  h.span
                    .class('text-sm text-muted-foreground/50 ml-2')
                    .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
              ),
            )
        : null,
    )
}
