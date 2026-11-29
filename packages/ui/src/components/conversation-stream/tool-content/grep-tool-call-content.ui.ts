import type { Html } from '@effect/ui/html'

import { CommandToken } from '../../command-token.ui'
import { StatusBadge } from '../status-badge.ui'
import type { GrepToolInput, ToolCallContentProps } from '../types'
import { getApprovalStatusColor } from '../utils/formatters'

const formatGrepResult = (content: string, outputModeInput: string | undefined) => {
  const lines = content.split('\n').filter((l) => l.trim())
  if (lines.length === 0) {
    return 'No matches found'
  }
  if (lines.length === 1 && content.toLowerCase().includes('no matches')) {
    return 'No matches found'
  }

  const outputMode = outputModeInput || 'files_with_matches'

  if (outputMode === 'count') {
    const firstLine = lines[0]
    if (lines.length === 1) {
      return firstLine
    }
    return `${firstLine} ... (${lines.length} files with counts)`
  }

  if (outputMode === 'files_with_matches') {
    return `Found matches in ${lines.length} file${lines.length === 1 ? '' : 's'}`
  }

  return `${lines.length} matching line${lines.length === 1 ? '' : 's'}`
}

export const GrepToolCallContent = <Msg>(h: Html.H<Msg>, input: ToolCallContentProps<GrepToolInput>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem } = input
  const formattedResult = toolResultContent ? formatGrepResult(toolResultContent, toolInput.output_mode) : null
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
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Grep'),
                  h.span.class('text-sm text-muted-foreground').children(CommandToken(h).children(toolInput.pattern)),
                ),
              toolInput.path ? h.div.class('text-sm text-muted-foreground mt-1').children(`in ${toolInput.path}`) : null,
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      formattedResult
        ? h.div
            .class('text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class('text-muted-foreground/50').children('⎿'),
              h.span.children(
                formattedResult,
                Boolean(toolResultContent && toolResultContent.split('\n').length > 1) &&
                  h.span
                    .class(`text-sm text-muted-foreground/50 ml-2 ${isFocused ? '' : 'invisible'}`)
                    .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
              ),
            )
        : null,
    )
}
