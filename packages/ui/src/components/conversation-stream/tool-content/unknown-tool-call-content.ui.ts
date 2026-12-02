import type { Html } from '@effect/ui/html'

import { formatToolNameForDisplay, truncateText } from '../utils/formatters'

export interface UnknownToolCallContentProps {
  toolName?: string
  toolInput?: Record<string, unknown>
  isCompleted?: boolean
  toolResultContent?: string
  isFocused?: boolean
  isGroupItem?: boolean
}

const formatToolInput = (toolInput: UnknownToolCallContentProps['toolInput']): string => {
  if (!toolInput) {
    return 'No input'
  }
  try {
    return Object.entries(toolInput)
      .slice(0, 2)
      .map(([key, value]) => {
        const displayValue =
          typeof value === 'string' && value.length > 50 ? truncateText(value, 50) : JSON.stringify(value)
        return `${key}: ${displayValue}`
      })
      .join(', ')
  } catch {
    return 'Complex input'
  }
}

export const UnknownToolCallContent = <Msg>(h: Html.H<Msg>, input: UnknownToolCallContentProps) => {
  const { toolName, toolInput, isCompleted, toolResultContent, isFocused, isGroupItem = false } = input

  return h.div
    .class('overflow-hidden text-sm')
    .children(
      h.div
        .class('flex flex-col gap-1')
        .children(
          h.div
            .class('flex items-baseline gap-2')
            .children(
              h.span
                .class('text-sm font-semibold text-muted-foreground')
                .children(formatToolNameForDisplay(toolName)),
              h.span.class('text-muted-foreground/60 text-sm').children(formatToolInput(toolInput)),
            ),
          Boolean(isCompleted && toolResultContent && !isGroupItem) &&
            h.div.class('text-sm text-muted-foreground/60 truncate').children(truncateText(toolResultContent ?? '', 100)),
          Boolean(isFocused && !isGroupItem) &&
            h.span
              .class('text-sm text-muted-foreground italic')
              .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
        ),
    )
}
