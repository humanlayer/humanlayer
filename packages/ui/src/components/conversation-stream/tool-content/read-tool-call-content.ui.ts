import type { Html } from '@effect/ui/html'

import { OpenableFilename } from '../../openable-filename.ui'
import { StatusBadge } from '../status-badge.ui'
import type { ReadToolInput, ToolCallContentProps } from '../types'
import { formatFilePath, formatLineCount, formatToolResult, getApprovalStatusColor } from '../utils/formatters'

export interface ReadToolCallContentInput<Msg> extends ToolCallContentProps<ReadToolInput> {
  readonly workingDir?: string | undefined
  readonly onOpenFile?: ((filePath: string) => Msg) | undefined
}

const resultText = (formattedResult: string | null, lineCount: string | null) => {
  if (!formattedResult) {
    return `Read ${lineCount}`
  }
  // If formattedResult has line count, replace with accurate count
  const hasLineCount = formattedResult.includes(' lines)')
  if (hasLineCount && lineCount) {
    return formattedResult.replace(/\(\d+ lines\)/, `(${lineCount})`)
  }
  // If it's a truncated preview, add the line count
  if (lineCount && !hasLineCount && formattedResult.endsWith('...')) {
    return `${formattedResult} (${lineCount})`
  }
  return formattedResult
}

export const ReadToolCallContent = <Msg>(h: Html.H<Msg>, input: ReadToolCallContentInput<Msg>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem, workingDir, onOpenFile } = input
  const lineCount = toolResultContent ? formatLineCount(toolResultContent) : null
  const formattedResult = toolResultContent ? formatToolResult(toolResultContent) : null
  const displayPath = formatFilePath(toolInput.file_path, workingDir)
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor

  // Build display path with line numbers if applicable
  const displayPathWithLines = (() => {
    if (toolInput.limit || toolInput.offset !== undefined) {
      const startLine = toolInput.offset || 1
      const endLine = toolInput.limit ? startLine + toolInput.limit - 1 : undefined
      const lineRange = endLine ? `:${startLine}-${endLine}` : `:${startLine}-`
      return `${displayPath}${lineRange}`
    }
    return displayPath
  })()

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
                .class('flex items-baseline gap-2 flex-wrap')
                .children(
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Read'),
                  OpenableFilename(h, {
                    path: toolInput.file_path,
                    displayPath: displayPathWithLines,
                    onOpen: onOpenFile,
                  }),
                ),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      formattedResult || lineCount
        ? h.div
            .class('mt-1 text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class('text-muted-foreground/50').children('⎿'),
              h.span.children(
                resultText(formattedResult, lineCount),
                h.span
                  .class(`text-sm text-muted-foreground/50 ml-2 ${isFocused ? '' : 'invisible'}`)
                  .children(
                    h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'),
                    ' expand',
                    onOpenFile
                      ? [
                          h.span.class('mx-1').children('·'),
                          h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('o'),
                          ' open',
                        ]
                      : null,
                  ),
              ),
            )
        : null,
    )
}
