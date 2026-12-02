import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { ToolCallContentProps } from '../types'
import { getApprovalStatusColor, parseMcpToolName, truncateText } from '../utils/formatters'

export interface MCPToolCallContentProps extends ToolCallContentProps<Record<string, unknown>> {
  toolName: string
}

const formatToolInput = (toolInput: ToolCallContentProps<Record<string, unknown>>['toolInput']) => {
  if (!toolInput || Object.keys(toolInput).length === 0) {
    return null
  }
  try {
    const entries = Object.entries(toolInput).slice(0, 2)
    return entries
      .map(([key, value]) => {
        const displayValue =
          typeof value === 'string' && value.length > 30 ? truncateText(value, 30) : JSON.stringify(value)
        return `${key}: ${displayValue}`
      })
      .join(', ')
  } catch {
    return 'Complex input'
  }
}

export const MCPToolCallContent = <Msg>(h: Html.H<Msg>, input: MCPToolCallContentProps) => {
  const { toolName, toolInput, approvalStatus, isCompleted, toolResultContent, isFocused, isGroupItem } = input
  const { service, method } = parseMcpToolName(toolName)
  const formattedMethod = method.replace(/_/g, ' ')
  const displayName = `${service} - ${formattedMethod}`

  const resultPreview =
    !isCompleted || !toolResultContent ? null : truncateText(toolResultContent.split('\n')[0], 50)

  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const inputPreview = formatToolInput(toolInput)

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
                .children(h.span.class(`text-sm font-semibold ${statusColor || ''}`).children(displayName)),
              inputPreview ? h.div.class('text-sm text-muted-foreground mt-1 font-mono').children(inputPreview) : null,
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      isCompleted && resultPreview
        ? h.div
            .class('text-sm text-muted-foreground mt-1')
            .children(
              resultPreview,
              h.span
                .class(`text-sm text-muted-foreground/50 ml-2 ${isFocused ? '' : 'invisible'}`)
                .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
            )
        : null,
    )
}
