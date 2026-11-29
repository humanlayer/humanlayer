import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { LSToolInput, ToolCallContentProps } from '../types'
import { getApprovalStatusColor } from '../utils/formatters'

const formatLSResult = (content: string) => {
  if (!content || !content.trim()) {
    return 'Empty directory'
  }

  const lines = content.split('\n').filter((l) => l.trim())

  let fileCount = 0
  let dirCount = 0

  for (const line of lines) {
    const trimmedLine = line.trim()
    if (trimmedLine.endsWith('/')) {
      dirCount++
    } else if (
      trimmedLine &&
      !trimmedLine.startsWith('├') &&
      !trimmedLine.startsWith('│') &&
      !trimmedLine.startsWith('└')
    ) {
      fileCount++
    }
  }

  const items: Array<string> = []
  if (dirCount > 0) {
    items.push(`${dirCount} director${dirCount === 1 ? 'y' : 'ies'}`)
  }
  if (fileCount > 0) {
    items.push(`${fileCount} file${fileCount === 1 ? '' : 's'}`)
  }

  if (items.length === 0) {
    return `${lines.length} item${lines.length === 1 ? '' : 's'}`
  }

  return items.join(', ')
}

export const LSToolCallContent = <Msg>(h: Html.H<Msg>, input: ToolCallContentProps<LSToolInput>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem } = input
  const formattedResult = toolResultContent ? formatLSResult(toolResultContent) : null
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
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('List'),
                  toolInput.recursive ? h.span.class('text-sm text-muted-foreground').children('recursive') : null,
                ),
              h.div.class('mt-1 font-mono text-sm text-muted-foreground').children(toolInput.path),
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
                isFocused && toolResultContent && toolResultContent.split('\n').length > 1
                  ? h.span
                      .class('text-sm text-muted-foreground/50 ml-2')
                      .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand')
                  : null,
              ),
            )
        : null,
    )
}
