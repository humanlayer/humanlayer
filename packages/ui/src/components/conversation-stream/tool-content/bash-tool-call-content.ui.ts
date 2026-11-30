import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Check, Copy } from 'lucide'

import { Icon } from '../../../effect-ui/icon'
import { AnsiText } from '../../../lib/ansi-parser.ui'
import { hasAnsiCodes } from '../../../lib/ansi-parser'
import { Button } from '../../button.ui'
import { KeyboardShortcut } from '../../keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../tooltip.ui'
import { StatusBadge } from '../status-badge.ui'
import { formatToolResult, getApprovalStatusColor, parseExitCode } from '../utils/formatters'

const RESET_COPIED_DELAY = '2 seconds'

export const BashToolCallContentProps = Schema.Struct({
  toolInput: Schema.Struct({
    command: Schema.String,
    description: Schema.optional(Schema.String),
    timeout: Schema.optional(Schema.Number),
    run_in_background: Schema.optional(Schema.Boolean),
  }),
  approvalStatus: Schema.optional(Schema.Literals(['pending', 'approved', 'denied', 'resolved'])),
  toolResultContent: Schema.optional(Schema.String),
  isFocused: Schema.optional(Schema.Boolean),
  isGroupItem: Schema.optional(Schema.Boolean),
})

const BashToolCallContentMessage = UiSchema.TaggedEnum({
  ClickedCopyCommand: {},
  SucceededCopyCommand: {},
  FailedCopyCommand: {},
  ElapsedCopiedDelay: {},
})

const CopyCommand = Command.make('ui/CopyBashCommand', { args: { command: Schema.String } }, ({ command }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(command)).pipe(
    Effect.tapError((error) => Effect.logError('Failed to copy command:', error)),
    Effect.match({
      onSuccess: () => BashToolCallContentMessage.SucceededCopyCommand(),
      onFailure: () => BashToolCallContentMessage.FailedCopyCommand(),
    }),
  ),
)

// Draw it as `BashToolCallContent(h, { props: { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem } })`.
// The copy button's click does not stop propagation (the kit's handlers cannot).
export const BashToolCallContent = Html.component({
  name: 'UiBashToolCallContent',
  props: BashToolCallContentProps,
  model: Schema.Struct({ copied: Schema.Boolean }),
  message: BashToolCallContentMessage,
}).make({
  init: () => ({ copied: false }),
  update: {
    ClickedCopyCommand: ($) => $.run(CopyCommand.make({ command: $.props.toolInput.command })),
    SucceededCopyCommand: ($) => $.evolve({ copied: true }),
    FailedCopyCommand: ($) => $.model,
    ElapsedCopiedDelay: ($) => $.evolve({ copied: false }),
  },
  subscriptions: ($) =>
    $.model.copied
      ? [
          Subscription.make(
            'resetCopied',
            Stream.fromEffect(
              Effect.sleep(RESET_COPIED_DELAY).pipe(Effect.as(BashToolCallContentMessage.ElapsedCopiedDelay())),
            ),
          ),
        ]
      : [],
  view: (h, model) => {
    const { toolInput, approvalStatus, toolResultContent, isFocused, isGroupItem } = h.props
    const formattedResult = toolResultContent ? formatToolResult(toolResultContent, 2) : null
    const isDenied = approvalStatus === 'denied'
    const exitCode = parseExitCode(toolResultContent)
    const hasNonZeroExit = exitCode !== null && exitCode !== 0
    const isError = isDenied || hasNonZeroExit
    const approvalStatusColor = getApprovalStatusColor(approvalStatus)
    const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor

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
                    h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Bash'),
                    toolInput.description
                      ? h.span.class('text-sm text-muted-foreground').children(toolInput.description)
                      : null,
                  ),
                h.div
                  .class('mt-1 relative group')
                  .children(
                    h.pre
                      .class(
                        'text-xs font-mono bg-[var(--terminal-bg-alt)] text-[var(--terminal-accent)] border border-[var(--terminal-border)] tracking-tight shadow-sm px-2 py-1 pr-6 rounded-md max-h-32 overflow-x-auto overflow-y-auto whitespace-pre-wrap break-all',
                      )
                      .children(toolInput.command),
                    Tooltip(h, {
                      props: {},
                      view: (tooltip) =>
                        TooltipTrigger(
                          tooltip,
                          Button(h, {
                            variant: 'ghost',
                            size: 'icon',
                            class: `absolute top-0.5 right-0.5 w-5 h-5 min-h-0 ${isFocused ? '' : 'opacity-0 group-hover:opacity-100'}`,
                          }).on('click', () => BashToolCallContentMessage.ClickedCopyCommand()),
                        )
                          .children(
                            model.copied
                              ? Icon(h, 'Check', Check, { class: 'w-2.5 h-2.5 text-success' })
                              : Icon(h, 'Copy', Copy, { class: 'w-2.5 h-2.5' }),
                            TooltipContent(h, tooltip, {
                              class: 'flex items-center gap-1.5',
                              children: [
                                h.span.children('Copy command'),
                                KeyboardShortcut(h, { size: 'xs', class: '!text-muted-foreground' }).children('Y'),
                              ],
                            }),
                          ),
                    }),
                  ),
              ),
            h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
          ),
        toolInput.run_in_background
          ? h.div.class('text-sm text-muted-foreground').children('Running in background')
          : null,
        toolInput.timeout ? h.div.class('text-sm text-muted-foreground').children(`Timeout: ${toolInput.timeout}ms`) : null,
        formattedResult
          ? h.div
              .class(
                `mt-1 text-sm ${isError ? 'text-[var(--terminal-error)]' : 'text-muted-foreground'} font-mono flex items-start gap-1`,
              )
              .children(
                h.span
                  .class(isError ? 'text-[var(--terminal-error)]/50' : 'text-muted-foreground/50')
                  .children('⎿'),
                h.span
                  .class('whitespace-pre-line')
                  .children(
                    toolResultContent && hasAnsiCodes(toolResultContent)
                      ? AnsiText(h, { content: formattedResult })
                      : formattedResult,
                    h.span
                      .class(`text-sm text-muted-foreground/50 ml-2 ${isFocused ? '' : 'invisible'}`)
                      .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand'),
                  ),
              )
          : null,
      )
  },
})
