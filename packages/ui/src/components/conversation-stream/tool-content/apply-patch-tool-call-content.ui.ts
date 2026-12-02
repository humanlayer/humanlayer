import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { areOptionsEqual, DIFFS_TAG_NAME, FileDiff, getSingularPatch } from '@pierre/diffs'
import { Effect, Schema, Stream } from 'effect'

import { bridgeStream, readBridge } from '../../../effect-ui/bridge'
import { ThemeBridge } from '../../../effect-ui/theme-bridge'
import { DiffStyleProvider, diffStyleOf } from '../../diff-style-provider.ui'
import { OpenableFilename } from '../../openable-filename.ui'
import { diffLayoutUnsafeCSS } from '../diff-style-overrides'
import { shikiThemeOf, themeStyle } from '../diff-viewer.ui'
import { StatusBadge } from '../status-badge.ui'
import type { ApplyPatchToolInput, ToolCallContentProps } from '../types'
import { formatFilePath, getApprovalStatusColor } from '../utils/formatters'
import { parseApplyPatch, type ParsedApplyPatchHunk } from './apply-patch-parser'

// Pierre's `FileDiff` on the host node, as React's `PatchDiff` drove it: hydrate once, then `setOptions` and `render` on each change.
const DrawPatchDiff = Mount.makeStream(
  'UiDrawPatchDiff',
  { args: { patch: Schema.String, theme: Schema.String, diffStyle: Schema.Literals(['split', 'unified']) } },
  (node: unknown, _args, changes) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* (_queue) {
        let instance: FileDiff | undefined
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            instance?.cleanUp()
            instance = undefined
          }),
        )
        yield* Stream.runForEach(changes, ({ patch, theme, diffStyle }) =>
          Effect.sync(() => {
            if (!(node instanceof HTMLElement)) {
              return
            }
            const fileDiff = getSingularPatch(patch)
            const options = {
              theme,
              diffStyle,
              diffIndicators: 'classic',
              disableFileHeader: true,
              overflow: 'wrap',
              unsafeCSS: diffLayoutUnsafeCSS,
            } as const
            if (instance === undefined) {
              instance = new FileDiff(options, undefined, true)
              instance.hydrate({
                fileDiff,
                fileContainer: node,
                lineAnnotations: undefined,
                prerenderedHTML: undefined,
              })
            }
            const forceRender = !areOptionsEqual(instance.options, options)
            instance.setOptions(options)
            instance.render({ forceRender, fileDiff, lineAnnotations: undefined })
          }),
        ).pipe(Effect.forkScoped)
      }),
    ).pipe(Stream.map(() => Component.noop)),
)

const PatchDiffMessage = UiSchema.TaggedEnum({ ChangedShikiTheme: { shikiTheme: Schema.String } })

// The port of Pierre's React `PatchDiff` as `ApplyPatchToolCallContent` used it: the theme is the bridged theme and the style comes from
// an optional `DiffStyleProvider` above. Give each one drawn in a view its own `key`.
const PatchDiff = Html.component({
  name: 'UiApplyPatchDiff',
  props: Schema.Struct({ patch: Schema.String }),
  model: Schema.Struct({ shikiTheme: Schema.String }),
  message: PatchDiffMessage,
  reads: { diffStyle: { owner: DiffStyleProvider, optional: true } },
}).make({
  init: ($) => $.set({ shikiTheme: shikiThemeOf(readBridge(ThemeBridge)) }),
  update: { ChangedShikiTheme: ($, { shikiTheme }) => $.evolve({ shikiTheme }) },
  subscriptions: () => [
    Subscription.make(
      'theme',
      bridgeStream(ThemeBridge).pipe(
        Stream.map((bridged) => PatchDiffMessage.ChangedShikiTheme({ shikiTheme: shikiThemeOf(bridged) })),
      ),
    ),
  ],
  view: (h, model) =>
    h
      .el(DIFFS_TAG_NAME)
      .attr('style', themeStyle)
      .onMount(
        DrawPatchDiff({
          patch: h.props.patch,
          theme: model.shikiTheme,
          diffStyle: diffStyleOf(h.reads.diffStyle) === 'split' ? 'split' : 'unified',
        }),
      ),
})

export interface ApplyPatchToolCallContentInput<Msg> extends ToolCallContentProps<ApplyPatchToolInput> {
  readonly workingDir?: string | undefined
  readonly onOpenFile?: ((filePath: string) => Msg) | undefined
}

/**
 * Generate a unified diff for a new file (add operation).
 * Format:
 *   --- /dev/null
 *   +++ b/path/to/file.txt
 *   @@ -0,0 +1,N @@
 *   +line 1
 *   +line 2
 */
function sanitizeUnifiedDiffPath(filePath: string): string {
  return filePath.replace(/\n/g, ' ')
}

export function generateUnifiedDiffForAdd(filePath: string, content: string): string {
  const lines = content.split('\n')
  // Remove trailing empty line if content ends with newline
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop()
  }
  const lineCount = lines.length

  const diffPath = sanitizeUnifiedDiffPath(filePath)
  const header = `diff --git a/${diffPath} b/${diffPath}
--- /dev/null
+++ b/${diffPath}
@@ -0,0 +1,${lineCount} @@`

  const diffLines = lines.map((l) => '+' + l).join('\n')

  return header + '\n' + diffLines
}

/**
 * Generate a unified diff for an update operation from parsed hunks.
 * Format:
 *   --- a/path/to/file.txt
 *   +++ b/path/to/file.txt
 *   @@ -1,N +1,M @@
 *   -old line
 *   +new line
 */
export function generateUnifiedDiffForUpdate(filePath: string, hunks: ParsedApplyPatchHunk[]): string {
  const diffPath = sanitizeUnifiedDiffPath(filePath)
  const header = `diff --git a/${diffPath} b/${diffPath}
--- a/${diffPath}
+++ b/${diffPath}`

  const hunkStrings = hunks.map((hunk) => {
    const oldCount = hunk.oldLines.length
    const newCount = hunk.newLines.length
    // Use line 1 as placeholder since we don't have actual line numbers
    const hunkHeader = `@@ -1,${oldCount} +1,${newCount} @@`

    // Rebuild the diff lines
    const diffLines: string[] = []

    // Find common context at start
    let commonStart = 0
    while (
      commonStart < hunk.oldLines.length &&
      commonStart < hunk.newLines.length &&
      hunk.oldLines[commonStart] === hunk.newLines[commonStart]
    ) {
      diffLines.push(' ' + hunk.oldLines[commonStart])
      commonStart++
    }

    // Find common context at end
    let commonEnd = 0
    while (
      commonEnd < hunk.oldLines.length - commonStart &&
      commonEnd < hunk.newLines.length - commonStart &&
      hunk.oldLines[hunk.oldLines.length - 1 - commonEnd] === hunk.newLines[hunk.newLines.length - 1 - commonEnd]
    ) {
      commonEnd++
    }

    // Add deletions (middle part of old)
    for (let j = commonStart; j < hunk.oldLines.length - commonEnd; j++) {
      diffLines.push('-' + hunk.oldLines[j])
    }

    // Add additions (middle part of new)
    for (let j = commonStart; j < hunk.newLines.length - commonEnd; j++) {
      diffLines.push('+' + hunk.newLines[j])
    }

    // Add trailing context
    for (let j = hunk.oldLines.length - commonEnd; j < hunk.oldLines.length; j++) {
      diffLines.push(' ' + hunk.oldLines[j])
    }

    return hunkHeader + '\n' + diffLines.join('\n')
  })

  return header + '\n' + hunkStrings.join('\n')
}

const operationPrefix = (type: 'add' | 'update' | 'delete' | 'move') => {
  switch (type) {
    case 'add':
      return '+ '
    case 'delete':
      return '- '
    case 'move':
      return '→ '
    default:
      return ''
  }
}

// `ApplyPatchToolCallContent(h, { toolInput, approvalStatus, ..., workingDir, onOpenFile: (path) => msg })`. Each operation's diff is a keyed child,
// so a parent that draws several of these in one view must put each in its own keyed component.
export const ApplyPatchToolCallContent = <Msg>(h: Html.H<Msg>, input: ApplyPatchToolCallContentInput<Msg>) => {
  const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem, workingDir, onOpenFile } = input
  const operations = parseApplyPatch(toolInput.patch_text || '')
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor
  const isDenied = approvalStatus === 'denied'
  const filePaths = operations.map((op) => op.filePath)
  const singleOperation = operations.length === 1 ? operations[0] : undefined
  const displayLabel =
    operations.length === 1 ? formatFilePath(filePaths[0], workingDir) : `${operations.length} files`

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
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Patch'),
                  singleOperation
                    ? OpenableFilename(h, {
                        path: singleOperation.filePath,
                        displayPath: displayLabel,
                        onOpen: onOpenFile,
                      })
                    : h.span.class('text-sm text-muted-foreground').children(displayLabel),
                ),
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      h.div.class('mt-2 space-y-3').children(
        operations.map((op, idx) => {
          const diff =
            op.type === 'add' && op.content !== undefined
              ? PatchDiff(h, {
                  key: String(idx),
                  props: { patch: generateUnifiedDiffForAdd(op.filePath, op.content) },
                })
              : (op.type === 'update' || op.type === 'move') && op.hunks && op.hunks.length > 0
                ? PatchDiff(h, {
                    key: String(idx),
                    props: { patch: generateUnifiedDiffForUpdate(op.targetPath ?? op.filePath, op.hunks) },
                  })
                : h.pre
                    .class('p-3 text-sm font-mono overflow-x-auto bg-muted/30')
                    .children(h.code.class('language-diff').children(op.rawPatch))
          return h.div
            .key(String(idx))
            .class('border rounded-md overflow-hidden')
            .children(
              operations.length > 1
                ? h.div
                    .class('px-3 py-1.5 bg-muted/50 border-b text-sm flex items-center gap-2')
                    .children(
                      h.span.class('text-muted-foreground').children(operationPrefix(op.type)),
                      OpenableFilename(h, {
                        key: `${idx}-file`,
                        path: op.filePath,
                        displayPath: formatFilePath(op.filePath, workingDir),
                        onOpen: onOpenFile,
                      }),
                      op.type === 'move' && op.targetPath
                        ? [
                            h.span.class('text-muted-foreground').children('→'),
                            OpenableFilename(h, {
                              key: `${idx}-target`,
                              path: op.targetPath,
                              displayPath: formatFilePath(op.targetPath, workingDir),
                              onOpen: onOpenFile,
                            }),
                          ]
                        : null,
                    )
                : null,
              diff,
            )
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
