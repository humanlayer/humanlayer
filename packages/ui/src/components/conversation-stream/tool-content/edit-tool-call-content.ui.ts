import type { Html } from '@effect/ui/html'

import { OpenableFilename } from '../../openable-filename.ui'
import { DiffViewer } from '../diff-viewer.ui'
import { StatusBadge } from '../status-badge.ui'
import type { EditToolInput, ToolCallContentProps } from '../types'
import { formatFilePath, getApprovalStatusColor } from '../utils/formatters'

export interface EditToolCallContentInput<Msg> extends ToolCallContentProps<EditToolInput> {
  readonly workingDir?: string | undefined
  readonly onOpenFile?: ((filePath: string) => Msg) | undefined
}

// Draw it as `EditToolCallContent(h, { toolInput, approvalStatus, ..., onOpenFile: (path) => msg })`. It draws one DiffViewer child, so
// a parent that draws several of these in one view must put each in its own keyed component.
export const EditToolCallContent = <Msg>(h: Html.H<Msg>, input: EditToolCallContentInput<Msg>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem, workingDir, onOpenFile } = input
  const displayPath = formatFilePath(toolInput.file_path, workingDir)
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const isDenied = approvalStatus === 'denied'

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
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Edit'),
                  toolInput.replace_all
                    ? h.span.class('text-sm text-muted-foreground').children('Replace all occurrences')
                    : null,
                  OpenableFilename(h, { path: toolInput.file_path, displayPath, onOpen: onOpenFile }),
                ),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      h.div.class('mt-2').children(
        DiffViewer(h, {
          props: {
            oldContent: toolInput.old_string || '',
            newContent: toolInput.new_string || '',
            showFullFile: false,
            fileName: toolInput.file_path,
          },
        }),
      ),
      !isDenied
        ? h.div
            .class('text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class(isFocused ? 'text-muted-foreground/50' : 'invisible').children('⎿'),
              h.span
                .class(`text-xs text-muted-foreground/50 ${isFocused ? '' : 'invisible'}`)
                .children(
                  h.kbd.class('px-1 py-0.5 text-xs bg-muted/50 rounded').children('i'),
                  ' expand',
                  onOpenFile
                    ? [
                        h.span.class('mx-1').children('·'),
                        h.kbd.class('px-1 py-0.5 text-xs bg-muted/50 rounded').children('o'),
                        ' open',
                      ]
                    : null,
                ),
            )
        : null,
      isDenied && toolResultContent
        ? h.div
            .class('mt-1 text-sm text-[var(--terminal-error)] font-mono flex items-start gap-1')
            .children(h.span.class('text-[var(--terminal-error)]/50').children('⎿'), h.span.children(toolResultContent))
        : null,
    )
}
