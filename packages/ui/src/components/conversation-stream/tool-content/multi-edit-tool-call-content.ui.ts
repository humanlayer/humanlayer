import type { Html } from '@effect/ui/html'

import { OpenableFilename } from '../../openable-filename.ui'
import { DiffViewer } from '../diff-viewer.ui'
import { StatusBadge } from '../status-badge.ui'
import type { MultiEditToolInput, ToolCallContentProps } from '../types'
import { formatFilePath, getApprovalStatusColor } from '../utils/formatters'

export interface MultiEditToolCallContentInput<Msg> extends ToolCallContentProps<MultiEditToolInput> {
  readonly workingDir?: string | undefined
  readonly onOpenFile?: ((filePath: string) => Msg) | undefined
  readonly fileSnapshot?: { readonly content: string } | undefined
}

// Draw it as `MultiEditToolCallContent(h, { toolInput, ..., onOpenFile: (path) => msg })`. It draws one DiffViewer child, so
// a parent that draws several of these in one view must put each in its own keyed component.
export const MultiEditToolCallContent = <Msg>(h: Html.H<Msg>, input: MultiEditToolCallContentInput<Msg>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem, workingDir, onOpenFile, fileSnapshot } =
    input
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const isDenied = approvalStatus === 'denied'

  const edits = Array.isArray(toolInput.edits) ? toolInput.edits : []

  // Apply all edits sequentially to get the full diff
  const getResultContent = () => {
    if (!fileSnapshot?.content) {
      // If no snapshot, create a simplified diff from the edits themselves
      return {
        oldContent: edits.map((e) => e.old_string || '').join('\n...\n'),
        newContent: edits.map((e) => e.new_string || '').join('\n...\n'),
      }
    }

    let resultContent = fileSnapshot.content
    for (const edit of edits) {
      if (edit.replace_all) {
        resultContent = resultContent.split(edit.old_string).join(edit.new_string)
      } else {
        resultContent = resultContent.replace(edit.old_string, edit.new_string)
      }
    }

    return { oldContent: fileSnapshot.content, newContent: resultContent }
  }

  const { oldContent, newContent } = getResultContent()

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
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('MultiEdit'),
                  OpenableFilename(h, {
                    path: toolInput.file_path,
                    displayPath: formatFilePath(toolInput.file_path, workingDir),
                    onOpen: onOpenFile,
                  }),
                ),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      h.div
        .class('mt-2')
        .children(
          DiffViewer(h, { props: { oldContent, newContent, showFullFile: !!fileSnapshot } }),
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
            .children(
              h.span.class('text-[var(--terminal-error)]/50').children('⎿'),
              h.span.children(toolResultContent),
            )
        : null,
    )
}
