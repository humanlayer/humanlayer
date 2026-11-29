import { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { AnsiText } from '../../lib/ansi-parser.ui'
import { hasAnsiCodes } from '../../lib/ansi-parser'
import { Badge } from '../badge.ui'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../dialog.ui'
import { ScrollArea } from '../scroll-area.ui'
import { DiffViewer } from './diff-viewer.ui'
import { EventIcon } from './event-icon.ui'
import type { ConversationEvent } from './types'
import { formatFilePath, parseExitCode, parseMcpTextContent, parseMcpToolName, truncateText } from './utils/formatters'

// What the tool inputs hold, whichever tool wrote them; the JSON is untrusted, as in the React file.
interface ToolArgs {
  readonly file_path?: string
  readonly content?: string
  readonly old_string?: string
  readonly new_string?: string
  readonly edits?: ReadonlyArray<{ readonly old_string?: string; readonly new_string?: string }>
  readonly plan?: string
  readonly subagent_type?: string
  readonly description?: string
  readonly prompt?: string
  readonly url?: string
  readonly command?: string
  readonly pattern?: string
  readonly [key: string]: unknown
}

const formatToolInput = (inputJson: string | undefined): string => {
  if (!inputJson) {
    return 'No input'
  }
  try {
    const parsed: unknown = JSON.parse(inputJson)
    return JSON.stringify(parsed, null, 2)
  } catch {
    return inputJson
  }
}

const isSubagentTool = (toolName: string | undefined) => toolName === 'Task' || toolName === 'Agent'

const subagentTypeOf = (toolCall: ConversationEvent | null): string | undefined => {
  if (!toolCall || !isSubagentTool(toolCall.toolName)) {
    return undefined
  }
  try {
    const args: ToolArgs = JSON.parse(toolCall.toolInputJson || '{}')
    return args.subagent_type || undefined
  } catch {
    return undefined
  }
}

const PRE_BOX = 'mt-1 whitespace-pre-wrap bg-muted/50 rounded-md p-3 break-words'
const OMITTED_TASK_KEYS = ['subagent_type', 'description', 'prompt']

export interface ToolResultModalInput<Msg, L extends View.Children<Msg>, F extends View.Children<Msg>> {
  readonly key?: string | undefined
  /** The tool call event (contains tool name and input parameters) */
  readonly toolCall: ConversationEvent | null
  /** The tool result event (contains output/result) */
  readonly toolResult: ConversationEvent | null
  readonly workingDir?: string | undefined
  readonly onClose: () => Msg
  // Called once for the header and once for the input section; `key` is distinct per site, for a keyed child such as OpenableFilename.
  readonly renderFileLink?: ((filePath: string, workingDir: string | undefined, key: string) => L) | undefined
  readonly onOpenFile?: ((filePath: string) => Msg) | undefined
  readonly footer?: F | undefined
}

// The port of `<ToolResultModal />`, a controlled dialog open while `toolCall` or `toolResult` is set; it is `undefined` otherwise.
// Call: `ToolResultModal(h, { toolCall, toolResult, workingDir, onClose: () => msg, renderFileLink, onOpenFile: (path) => msg, footer: [...] })`.
// Escape never closes it (the React `onEscapeKeyDown` prevented it); the close button and a press outside call `onClose`.
// The file button's `stopPropagation()` is not reproduced (the kit's handlers cannot stop it).
export const ToolResultModal = <
  Msg,
  L extends View.Children<Msg> = readonly [],
  F extends View.Children<Msg> = readonly [],
>(
  h: Html.H<Msg>,
  input: ToolResultModalInput<Msg, L, F>,
) => {
  const { toolCall, toolResult, workingDir, renderFileLink, onOpenFile, footer } = input
  if (!toolResult && !toolCall) {
    return undefined
  }

  const bashExitCode = toolCall?.toolName === 'Bash' ? parseExitCode(toolResult?.toolResultContent) : null
  const isBashError = bashExitCode !== null && bashExitCode !== 0
  const subagentType = subagentTypeOf(toolCall)
  const isNamedSubagent = !!subagentType

  const renderFilePath = (filePath: string, key: string) => {
    if (renderFileLink) {
      return renderFileLink(filePath, workingDir, key)
    }
    const displayPath = formatFilePath(filePath, workingDir)
    if (onOpenFile) {
      return [
        h.button
          .key(key)
          .attr('type', 'button')
          .class('text-[var(--terminal-accent)] hover:underline cursor-pointer')
          .on('click', () => onOpenFile(filePath))
          .children(displayPath),
      ]
    }
    return [h.span.key(key).class('font-mono').children(displayPath)]
  }

  const title = () => {
    if (isSubagentTool(toolCall?.toolName) && toolCall?.toolInputJson) {
      try {
        const args: ToolArgs = JSON.parse(toolCall.toolInputJson)
        if (args.subagent_type) {
          return `Sub-agent: ${args.subagent_type}`
        }
      } catch {
        // Ignore parse errors
      }
    }
    return toolCall?.toolName || 'Tool Result'
  }

  const primaryParam = (call: ConversationEvent) => {
    if (!call.toolInputJson) {
      return ''
    }
    try {
      const args: ToolArgs = JSON.parse(call.toolInputJson)
      const toolName = call.toolName
      if (toolName === 'Read' && args.file_path) {
        return renderFilePath(args.file_path, 'file-link-header')
      }
      if (isSubagentTool(toolName) && args.description) {
        return truncateText(args.description, 60)
      }
      if (toolName === 'Bash' && args.command) {
        return truncateText(args.command, 60)
      }
      if ((toolName === 'Edit' || toolName === 'Write') && args.file_path) {
        return formatFilePath(args.file_path, workingDir)
      }
      if (toolName === 'Grep' && args.pattern) {
        return args.pattern
      }
      if (toolName === 'ExitPlanMode' && args.plan) {
        const firstLine = args.plan.split('\n')[0]?.trim() ?? ''
        return truncateText(firstLine, 60)
      }
      if (toolName === 'WebFetch' && args.url) {
        return truncateText(args.url, 60)
      }
      const firstValue = Object.values(args).find((v) => typeof v === 'string')
      return firstValue ? truncateText(String(firstValue), 60) : ''
    } catch {
      return ''
    }
  }

  const fileLine = (filePath: string | undefined) =>
    h.div
      .class('font-mono text-sm')
      .children(
        h.span.class('text-muted-foreground').children('File:'),
        ' ',
        filePath ? renderFilePath(filePath, 'file-link-input') : null,
      )

  const labelled = (label: string, value: View.Children<Msg>[number]) =>
    h.div.class('font-mono text-sm').children(h.span.class('text-muted-foreground').children(label), ' ', value)

  const renderToolInput = (call: ConversationEvent) => {
    if (!call.toolInputJson) {
      return null
    }
    try {
      const args: ToolArgs = JSON.parse(call.toolInputJson)
      const toolName = call.toolName

      if (toolName?.startsWith('mcp__')) {
        const { service, method } = parseMcpToolName(toolName)
        return h.div
          .class('space-y-2')
          .children(
            labelled('Service:', h.span.class('font-bold').children(service)),
            labelled('Method:', h.span.class('font-bold').children(method)),
            Object.keys(args).length > 0
              ? h.div
                  .class('font-mono text-sm')
                  .children(
                    h.span.class('text-muted-foreground').children('Parameters:'),
                    h.pre.class(PRE_BOX).children(JSON.stringify(args, null, 2)),
                  )
              : null,
          )
      }

      if (toolName === 'Write') {
        return h.div
          .class('space-y-2')
          .children(
            h.div
              .class('font-mono text-sm')
              .children(
                h.span.class('text-muted-foreground').children('File:'),
                ' ',
                renderFilePath(args.file_path ?? '', 'file-link-input'),
              ),
            h.div
              .class('font-mono text-sm')
              .children(h.span.class('text-muted-foreground').children('Content:'), h.pre.class(PRE_BOX).children(args.content)),
          )
      }

      if (toolName === 'Edit') {
        return h.div
          .class('space-y-2')
          .children(
            h.div
              .class('font-mono text-sm')
              .children(
                h.span.class('text-muted-foreground').children('File:'),
                ' ',
                renderFilePath(args.file_path ?? '', 'file-link-input'),
              ),
            h.div.class('mt-2').children(
              DiffViewer(h, {
                props: { oldContent: args.old_string || '', newContent: args.new_string || '', showFullFile: false },
              }),
            ),
          )
      }

      if (toolName === 'MultiEdit') {
        const edits = Array.isArray(args.edits) ? args.edits : []
        return h.div
          .class('space-y-2')
          .children(
            fileLine(args.file_path),
            h.div.class('font-mono text-sm mb-2').children(h.span.class('text-muted-foreground').children(`${edits.length} edits`)),
            h.div.class('mt-2 space-y-4').children(
              edits.map((edit, index) =>
                DiffViewer(h, {
                  key: String(index),
                  props: { oldContent: edit.old_string || '', newContent: edit.new_string || '', showFullFile: false },
                }),
              ),
            ),
          )
      }

      if (toolName === 'ExitPlanMode') {
        return h.div
          .class('space-y-2')
          .children(
            h.div
              .class('font-mono text-sm')
              .children(h.span.class('text-muted-foreground').children('Plan:'), h.pre.class(PRE_BOX).children(args.plan)),
          )
      }

      if (isSubagentTool(toolName) && args.subagent_type) {
        const otherEntries = Object.entries(args).filter(([k]) => !OMITTED_TASK_KEYS.includes(k))
        return h.div
          .class('space-y-3')
          .children(
            labelled('Sub-agent Type:', h.span.class('font-bold text-accent').children(args.subagent_type)),
            args.description ? labelled('Description:', h.span.class('italic').children(args.description)) : null,
            args.prompt
              ? h.div
                  .class('font-mono text-sm')
                  .children(
                    h.div.class('text-muted-foreground mb-1').children('Prompt:'),
                    h.pre.class(PRE_BOX).children(args.prompt),
                  )
              : null,
            otherEntries.length > 0
              ? h.div
                  .class('font-mono text-sm')
                  .children(
                    h.div.class('text-muted-foreground mb-1').children('Additional Parameters:'),
                    h.pre.class(PRE_BOX).children(JSON.stringify(Object.fromEntries(otherEntries), null, 2)),
                  )
              : null,
          )
      }

      if (toolName === 'WebFetch') {
        return h.div
          .class('space-y-2')
          .children(
            labelled('URL:', h.span.class('font-bold').children(args.url)),
            args.prompt ? labelled('Prompt:', h.span.class('italic').children(args.prompt)) : null,
          )
      }

      if (toolName === 'Bash') {
        return h.div
          .class('space-y-3')
          .children(
            h.pre
              .class('font-mono text-sm whitespace-pre-wrap bg-muted/50 rounded-md p-4 break-words')
              .children(formatToolInput(call.toolInputJson)),
            args.description ? labelled('Description:', h.span.class('italic').children(args.description)) : null,
            h.div
              .class('font-mono text-xs')
              .children(
                h.span.class('text-muted-foreground').children('Command:'),
                h.pre
                  .class(
                    'mt-1 whitespace-pre-wrap bg-[var(--terminal-bg-alt)] text-[var(--terminal-accent)] border border-[var(--terminal-border)] tracking-tight shadow-sm rounded-md px-3 py-2 break-words',
                  )
                  .children(args.command),
              ),
          )
      }

      return h.pre
        .class('font-mono text-sm whitespace-pre-wrap bg-muted/50 rounded-md p-4 break-words')
        .children(formatToolInput(call.toolInputJson))
    } catch {
      return h.pre
        .class('font-mono text-sm whitespace-pre-wrap bg-muted/50 rounded-md p-4 break-words')
        .children(call.toolInputJson)
    }
  }

  const resultBody = (result: ConversationEvent) => {
    const content = toolCall?.toolName?.startsWith('mcp__')
      ? parseMcpTextContent(result.toolResultContent)
      : result.toolResultContent
    if (!content) {
      return 'No content'
    }
    // Claude emits "Bash" while CodeLayer/Codex emits "bash", so match either casing.
    const isBashTool = toolCall?.toolName === 'Bash' || toolCall?.toolName === 'bash'
    if (isBashTool && hasAnsiCodes(content)) {
      return AnsiText(h, { content })
    }
    return content
  }

  return Dialog(h, {
    key: input.key,
    props: { open: true },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: ({ reason }) => (reason === 'escape-key' ? undefined : input.onClose()),
    },
    view: (dialog) =>
      DialogContent(h, dialog, {
        class: 'w-[90vw] max-w-[90vw] h-[85vh] p-0 sm:max-w-[90vw] flex flex-col overflow-hidden',
        children: [
          DialogHeader(h, { class: 'px-4 py-3 border-b bg-background flex-none' }).children(
            DialogTitle(h, dialog, { class: 'text-sm font-mono' }).children(
              h.div.class('flex items-center gap-2').children(
                h.span.class('text-accent').children(
                  EventIcon(h, {
                    type: 'tool_call',
                    toolName: toolCall?.toolName,
                    isCompleted: toolCall?.isCompleted,
                    isNamedSubagent,
                    size: 'md',
                  }),
                ),
                h.span.children(
                  title(),
                  !toolResult && toolCall && !toolCall.isCompleted
                    ? h.span.class('text-xs text-muted-foreground ml-2').children('(in progress)')
                    : null,
                ),
                toolCall?.toolInputJson
                  ? h.span.class('text-xs text-muted-foreground').children(primaryParam(toolCall))
                  : null,
              ),
            ),
          ),
          h.div.class('flex-1 overflow-hidden').children(
            ScrollArea(h, {
              key: input.key === undefined ? undefined : `${input.key}-scroll`,
              class: 'h-full',
              children: [
                h.div.class('px-4 py-4 space-y-4').children(
                  toolCall?.toolInputJson ? renderToolInput(toolCall) : null,
                  toolResult
                    ? h.div.children(
                        h.div
                          .class('flex items-center gap-2 mb-2')
                          .children(
                            h.h3.class('text-sm font-medium text-muted-foreground').children('Result'),
                            isBashError
                              ? Badge(h, {
                                  variant: 'outline',
                                  class: 'text-[var(--terminal-error)] border-[var(--terminal-error)]/50 text-xs uppercase',
                                }).children('failed')
                              : null,
                          ),
                        h.pre.class('font-mono text-sm whitespace-pre-wrap break-words').children(resultBody(toolResult)),
                      )
                    : null,
                ),
              ],
            }),
          ),
          footer
            ? h.div
                .class('px-4 py-2 border-t bg-muted/30 flex justify-between items-center flex-none')
                .children(footer)
            : null,
        ],
      }) ?? View.text(''),
  })
}
