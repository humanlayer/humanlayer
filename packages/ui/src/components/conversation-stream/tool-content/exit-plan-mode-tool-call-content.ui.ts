import type { Html } from '@effect/ui/html'

import { MarkdownRenderer } from '../../markdown-renderer.ui'
import { StatusBadge } from '../status-badge.ui'
import type { ExitPlanModeToolInput, ToolCallContentProps } from '../types'
import { formatToolResult, getApprovalStatusColor } from '../utils/formatters'

// `ExitPlanModeToolCallContent(h, { toolInput, approvalStatus, isCompleted, toolResultContent, isGroupItem })`.
export const ExitPlanModeToolCallContent = <Msg>(
  h: Html.H<Msg>,
  input: ToolCallContentProps<ExitPlanModeToolInput>,
) => {
  const { toolInput, approvalStatus, isCompleted, toolResultContent, isGroupItem } = input
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor

  const isDenied = approvalStatus === 'denied'
  let preview = toolResultContent ? formatToolResult(toolResultContent) : null

  if (isDenied && !preview) {
    preview = 'Denied'
  }

  const planLines = toolInput.plan.split('\n').filter((l) => l.trim())
  const lineCount = planLines.length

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
                .children(
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Exit Plan Mode'),
                  h.span.class('text-sm text-muted-foreground').children(`${lineCount} lines`),
                ),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      h.div.class('mt-2').children(MarkdownRenderer(h, { props: { content: toolInput.plan } })),
      isCompleted
        ? h.div
            .class('mt-1 text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class('text-muted-foreground/50').children('⎿'),
              h.span
                .class(isDenied ? 'text-[var(--terminal-error)]' : '')
                .children(isDenied && (preview || 'Denied'), !isDenied && 'Plan mode exited successfully'),
            )
        : null,
    )
}
