import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { ToolCallContentProps, WebSearchToolInput } from '../types'
import { getApprovalStatusColor } from '../utils/formatters'

const formatSearchResult = (content: string) => {
  const lines = content.split('\n').filter((l) => l.trim())

  const countMatch = content.match(/(\d+)\s+result/i)
  if (countMatch) {
    return `Found ${countMatch[1]} result${countMatch[1] !== '1' ? 's' : ''}`
  }

  if (lines.length === 0) {
    return 'No results found'
  }

  return 'Retrieved search results'
}

const filterDescriptionsOf = (toolInput: WebSearchToolInput) => {
  const filterDescriptions: string[] = []
  if (toolInput.allowed_domains && toolInput.allowed_domains.length > 0) {
    const domainList = toolInput.allowed_domains.slice(0, 2).join(', ')
    const more = toolInput.allowed_domains.length > 2 ? `, +${toolInput.allowed_domains.length - 2} more` : ''
    filterDescriptions.push(`from ${domainList}${more}`)
  }
  if (toolInput.blocked_domains && toolInput.blocked_domains.length > 0) {
    const domainList = toolInput.blocked_domains.slice(0, 2).join(', ')
    const more = toolInput.blocked_domains.length > 2 ? `, +${toolInput.blocked_domains.length - 2} more` : ''
    filterDescriptions.push(`excluding ${domainList}${more}`)
  }
  return filterDescriptions
}

// `WebSearchToolCallContent(h, { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem })`.
export const WebSearchToolCallContent = <Msg>(h: Html.H<Msg>, input: ToolCallContentProps<WebSearchToolInput>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem } = input
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const formattedResult = toolResultContent ? formatSearchResult(toolResultContent) : null
  const filterDescriptions = filterDescriptionsOf(toolInput)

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
                .children(h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Web Search')),
              h.div.class('mt-1').children(h.span.class('italic text-muted-foreground').children(toolInput.query)),
              filterDescriptions.length > 0
                ? h.div.class('text-sm text-muted-foreground mt-1').children(filterDescriptions.join(', '))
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
                Boolean(isFocused && toolResultContent && toolResultContent.split('\n').length > 1) &&
                  h.span
                    .class('text-sm text-muted-foreground/50 ml-2')
                    .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
              ),
            )
        : null,
    )
}
