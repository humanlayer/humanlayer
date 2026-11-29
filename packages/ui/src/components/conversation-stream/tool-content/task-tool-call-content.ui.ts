import type { Html } from '@effect/ui/html'
import { ChevronRight } from 'lucide'

import { Icon } from '../../../effect-ui/icon'
import { StatusBadge } from '../status-badge.ui'
import type { TaskToolInput, ToolCallContentProps } from '../types'
import { getApprovalStatusColor, truncateText } from '../utils/formatters'

export const TaskToolCallContent = <Msg>(h: Html.H<Msg>, input: ToolCallContentProps<TaskToolInput>) => {
  const { toolInput, approvalStatus, isCompleted, toolResultContent, isFocused, isGroupItem } = input
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor

  const resultPreview = toolResultContent ? truncateText(toolResultContent.split('\n')[0], 80) : null

  return h.div
    .class('flex flex-col gap-1')
    .children(
      h.div
        .class('flex items-start justify-between w-full')
        .children(
          h.div
            .class('flex-1')
            .children(
              h.div
                .class('flex items-baseline gap-2')
                .children(
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children(toolInput.subagent_type || 'Agent'),
                  toolInput.description
                    ? h.span.class('text-sm text-muted-foreground').children(toolInput.description)
                    : null,
                ),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      !isCompleted && toolInput?.prompt
        ? h.div
            .class('text-sm text-muted-foreground ml-4')
            .children(
              Icon(h, 'ChevronRight', ChevronRight, { class: 'inline-block w-3 h-3 mr-1' }),
              h.span.class('italic').children(truncateText(toolInput.prompt, 100)),
            )
        : null,
      resultPreview ? h.div.class('text-sm text-muted-foreground ml-4 mt-1').children(resultPreview) : null,
      isFocused && isCompleted && toolResultContent
        ? h.div
            .class('text-sm text-muted-foreground/60 ml-4')
            .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand')
        : null,
    )
}
