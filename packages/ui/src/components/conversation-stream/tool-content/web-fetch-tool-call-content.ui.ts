import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { ToolCallContentProps, WebFetchToolInput } from '../types'
import { getApprovalStatusColor } from '../utils/formatters'

const formatFetchResult = (content: string) => {
  const charCount = content.length
  if (charCount > 0) {
    const kbSize = (charCount / 1024).toFixed(1)
    return `Fetched ${kbSize}KB of content`
  }
  return 'No content retrieved'
}

// `WebFetchToolCallContent(h, { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem })`.
export const WebFetchToolCallContent = <Msg>(h: Html.H<Msg>, input: ToolCallContentProps<WebFetchToolInput>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem } = input
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const formattedResult = toolResultContent ? formatFetchResult(toolResultContent) : null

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
                .children(h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Web Fetch')),
              h.div
                .class('mt-1')
                .children(
                  h.a
                    .attrs({ href: toolInput.url, target: '_blank', rel: 'noopener noreferrer' })
                    .class('text-sm text-accent underline hover:text-accent/80 transition-colors')
                    .children(toolInput.url),
                ),
              toolInput.prompt
                ? h.div.class('text-sm text-muted-foreground italic mt-1').children(`“${toolInput.prompt}”`)
                : null,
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
                Boolean(isFocused && toolResultContent && toolResultContent.length > 100) &&
                  h.span
                    .class('text-sm text-muted-foreground/50 ml-2')
                    .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
              ),
            )
        : null,
    )
}
