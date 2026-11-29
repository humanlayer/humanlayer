import type { Html } from '@effect/ui/html'
import { Send } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'

// `onInterruptAndSend` is the message a click sends: `InterruptAndSendButton(h, { isNarrow, onInterruptAndSend: ClickedInterruptAndSend() })`.
export const InterruptAndSendButton = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly onInterruptAndSend: Msg
    readonly isNarrow: boolean
    readonly disabled?: boolean | undefined
    readonly shortcut?: string | undefined
    readonly class?: string | undefined
  },
) =>
  Button(h, {
    variant: 'destructive',
    size: 'sm',
    class: cn(input.isNarrow ? 'h-7 px-2' : 'h-auto py-0.5 px-2 text-xs', input.class),
  })
    .disabled(input.disabled === true)
    .on('click', input.onInterruptAndSend)
    .children(
      Icon(h, 'Send', Send, { class: input.isNarrow ? 'h-3.5 w-3.5' : 'h-3 w-3 mr-1' }),
      input.isNarrow
        ? null
        : [
            h.span.children('Interrupt & Send'),
            KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(input.shortcut ?? 'Ctrl+Enter'),
          ],
    )
