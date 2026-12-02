import type { Html } from '@effect/ui/html'

import { StatusBadge } from '../status-badge.ui'
import type { NotebookEditToolInput, ToolCallContentProps } from '../types'
import { formatFilePath, getApprovalStatusColor, truncateText } from '../utils/formatters'

export interface NotebookEditToolCallContentProps extends ToolCallContentProps<NotebookEditToolInput> {
  workingDir?: string
}

const resultVerb = (editMode: string) => {
  if (editMode === 'delete') {
    return 'deleted'
  }
  return editMode === 'insert' ? 'inserted' : 'updated'
}

export const NotebookEditToolCallContent = <Msg>(h: Html.H<Msg>, input: NotebookEditToolCallContentProps) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem, isCompleted, workingDir } = input
  const displayPath = formatFilePath(toolInput.notebook_path, workingDir)
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const isDenied = approvalStatus === 'denied'
  const editMode = toolInput.edit_mode || 'replace'
  const showDiff = approvalStatus === 'pending' || approvalStatus === undefined || !isCompleted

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
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('NotebookEdit'),
                  h.span.class('text-sm text-muted-foreground').children(`${editMode} cell in `),
                  h.code.class('text-sm font-mono text-muted-foreground').children(displayPath),
                ),
              toolInput.cell_number !== undefined
                ? h.div.class('text-sm text-muted-foreground mt-1').children(`Cell: ${toolInput.cell_number}`)
                : null,
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      showDiff && editMode !== 'delete' && toolInput.new_source
        ? h.div
            .class('mt-2 border rounded p-2 bg-muted/20')
            .children(
              h.div
                .class('text-sm text-muted-foreground mb-1')
                .children(
                  editMode === 'insert' ? 'New Cell Content:' : 'Cell Content:',
                  toolInput.cell_type
                    ? h.span.class('ml-2 px-2 py-0.5 bg-muted rounded text-sm').children(toolInput.cell_type)
                    : null,
                ),
              h.pre
                .class('text-sm font-mono bg-muted/30 p-2 rounded overflow-x-auto max-h-32')
                .children(truncateText(toolInput.new_source, 400)),
            )
        : null,
      editMode === 'delete' && showDiff
        ? h.div
            .class('mt-2 text-sm text-muted-foreground')
            .children(
              'Will delete cell',
              toolInput.cell_number !== undefined ? ` ${toolInput.cell_number}` : null,
            )
        : null,
      !showDiff && isCompleted
        ? h.div
            .class('mt-1 text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class('text-muted-foreground/50').children('⎿'),
              h.span
                .class(isDenied ? 'text-[var(--terminal-error)]' : '')
                .children(
                  isDenied ? toolResultContent : `Cell ${resultVerb(editMode)} successfully`,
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
