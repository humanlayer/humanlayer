import type { Html } from '@effect/ui/html'

import type { ToolCallContentProps } from '../types'
import { type BashOutputToolInput, parseToolResultContent } from './bash-output-tool-call-content'

const expandHint = <Msg>(h: Html.H<Msg>) =>
  h.span
    .class('text-sm text-muted-foreground/50 ml-2')
    .children(h.kbd.class('px-1 py-0.5 text-sm bg-muted/50 rounded').children('i'), ' expand')

const clip = (text: string | undefined) =>
  text && text.length > 100 ? `${text.substring(0, 100)}...` : text

/** Displays BashOutput tool calls, which retrieve output from background bash shells. */
export const BashOutputToolCallContent = <Msg>(
  h: Html.H<Msg>,
  input: ToolCallContentProps<BashOutputToolInput>,
) => {
  const { toolInput, isCompleted, toolResultContent, isFocused } = input
  const parsed = parseToolResultContent(toolResultContent || '')
  const hasResult = Boolean(isCompleted && toolResultContent)

  return h.div
    .class('overflow-hidden text-sm')
    .children(
      h.div
        .class('flex flex-col gap-1')
        .children(
          h.div
            .class('flex items-baseline gap-2')
            .children(
              h.span.class('text-sm font-semibold text-muted-foreground').children('Bash Output'),
              h.span.class('text-muted-foreground/60 text-sm').children(toolInput?.bash_id || 'No ID'),
            ),
          hasResult &&
            parsed.exitCode === 0 &&
            h.div
              .class('text-sm text-muted-foreground/60 truncate')
              .children(
                h.span.class('text-muted-foreground/50').children('⎿'),
                h.span.children(clip(parsed.stdout), isFocused && expandHint(h)),
              ),
          hasResult &&
            parsed.exitCode !== 0 &&
            h.div
              .class('text-sm truncate text-destructive')
              .children(
                h.span.class('text-muted-foreground/50').children('⎿'),
                h.span.children(clip(parsed.stderr), ` (Exit Code: ${parsed.exitCode})`, isFocused && expandHint(h)),
              ),
        ),
    )
}
