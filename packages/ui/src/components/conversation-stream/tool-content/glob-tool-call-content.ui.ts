import type { Html } from '@effect/ui/html'

import { CommandToken } from '../../command-token.ui'
import { StatusBadge } from '../status-badge.ui'
import type { GlobToolInput, ToolCallContentProps } from '../types'
import { getApprovalStatusColor } from '../utils/formatters'

const formatGlobResult = (content: string) => {
  const lines = content.split('\n').filter((l) => l.trim())
  if (lines.length === 0) {
    return 'No files matched'
  }

  if (lines.length === 1) {
    const firstLine = lines[0]
    if (firstLine !== undefined) {
      const fileName = firstLine.split('/').pop() || firstLine
      return `1 file: ${fileName}`
    }
  }

  return `${lines.length} file${lines.length === 1 ? '' : 's'} matched`
}

export const GlobToolCallContent = <Msg>(h: Html.H<Msg>, input: ToolCallContentProps<GlobToolInput>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem } = input
  const formattedResult = toolResultContent ? formatGlobResult(toolResultContent) : null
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
                .children(
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Glob'),
                  CommandToken(h).children(toolInput.pattern),
                ),
              toolInput.path ? h.div.class('text-sm text-muted-foreground mt-1').children(`in ${toolInput.path}`) : null,
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      formattedResult
        ? h.div
            .class('mt-1 text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class('text-muted-foreground/50').children('⎿'),
              h.span.children(
                formattedResult,
                Boolean(isFocused && toolResultContent && toolResultContent.split('\n').length > 1) &&
                  h.span
                    .class('text-sm text-muted-foreground/50 ml-2')
                    .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
              ),
            )
        : null,
    )
}
