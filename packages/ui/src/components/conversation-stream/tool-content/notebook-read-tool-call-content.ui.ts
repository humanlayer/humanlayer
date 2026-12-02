import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { NotebookReadToolInput, ToolCallContentProps } from '../types'
import { formatFilePath, formatToolResult, getApprovalStatusColor } from '../utils/formatters'

export interface NotebookReadToolCallContentProps extends ToolCallContentProps<NotebookReadToolInput> {
  workingDir?: string
}

export const NotebookReadToolCallContent = <Msg>(h: Html.H<Msg>, input: NotebookReadToolCallContentProps) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem, isCompleted, workingDir } = input
  const displayPath = formatFilePath(toolInput.notebook_path, workingDir)
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const isDenied = approvalStatus === 'denied'
  const formattedResult = toolResultContent ? formatToolResult(toolResultContent) : null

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
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('NotebookRead'),
                  h.code.class('text-sm font-mono text-muted-foreground').children(displayPath),
                ),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      isCompleted && formattedResult
        ? h.div
            .class('mt-1 text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class('text-muted-foreground/50').children('⎿'),
              h.span
                .class(isDenied ? 'text-[var(--terminal-error)]' : '')
                .children(
                  formattedResult,
                  isFocused && !isDenied
                    ? h.span
                        .class('text-sm text-muted-foreground/50 ml-2')
                        .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand')
                    : null,
                ),
            )
        : null,
    )
}
