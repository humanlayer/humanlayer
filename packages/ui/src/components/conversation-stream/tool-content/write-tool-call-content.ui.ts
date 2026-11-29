import type { Html } from '@effect/ui/html'

import { OpenableFilename } from '../../openable-filename.ui'
import { DiffViewer } from '../diff-viewer.ui'
import { StatusBadge } from '../status-badge.ui'
import type { ToolCallContentProps, WriteToolInput } from '../types'
import { formatFilePath, getApprovalStatusColor } from '../utils/formatters'

export interface WriteToolCallContentInput<Msg> extends ToolCallContentProps<WriteToolInput> {
  readonly workingDir?: string | undefined
  readonly fileSnapshot?: string | undefined
  readonly onOpenFile?: ((filePath: string) => Msg) | undefined
}

// Draw it as `WriteToolCallContent(h, { toolInput, approvalStatus, ..., fileSnapshot, onOpenFile: (path) => msg })`. It draws one DiffViewer child, so
// a parent that draws several of these in one view must put each in its own keyed component.
export const WriteToolCallContent = <Msg>(h: Html.H<Msg>, input: WriteToolCallContentInput<Msg>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem, workingDir, fileSnapshot, onOpenFile } =
    input
  const displayPath = formatFilePath(toolInput.file_path, workingDir)
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const isDenied = approvalStatus === 'denied'
  const isNewFile = !fileSnapshot || fileSnapshot.trim() === ''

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
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Write'),
                  h.span.class('text-sm text-muted-foreground').children(isNewFile ? 'Create new file' : 'Overwrite file'),
                  OpenableFilename(h, { path: toolInput.file_path, displayPath, onOpen: onOpenFile }),
                ),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      toolInput.content
        ? h.div.class('mt-2').children(
            DiffViewer(h, {
              props: {
                oldContent: fileSnapshot || '',
                newContent: toolInput.content || '',
                showFullFile: false,
                fileName: toolInput.file_path,
              },
            }),
          )
        : null,
      isDenied && toolResultContent
        ? h.div
            .class('mt-1 text-sm text-[var(--terminal-error)] font-mono flex items-start gap-1')
            .children(h.span.class('text-[var(--terminal-error)]/50').children('⎿'), h.span.children(toolResultContent))
        : null,
      !isDenied
        ? h.div
            .class('text-sm text-muted-foreground font-mono flex items-start gap-1')
            .children(
              h.span.class(isFocused ? 'text-muted-foreground/50' : 'invisible').children('⎿'),
              h.span
                .class(`text-sm text-muted-foreground/50 ${isFocused ? '' : 'invisible'}`)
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
            )
        : null,
    )
}
