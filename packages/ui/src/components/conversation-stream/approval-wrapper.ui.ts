import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { parseSuggestions, type PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import { LoaderCircle as Loader2, MessageCircleX } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { MarkdownRenderer } from '../markdown-renderer.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'
import { formatSuggestionLabel } from './suggestion-utils'
import type { ApprovalStatus } from './types'

export interface ApprovalWrapperProps {
  approvalStatus?: ApprovalStatus
  children: unknown
  onApprove: () => void
  onStartDeny: () => void
  onCancelDeny?: () => void
  /** Called when DENY button is clicked (in denying mode with feedback) */
  onSubmitDeny?: () => void
  isApproving?: boolean
  isDenying?: boolean
  /** Whether there is text in the denial feedback input (enables the deny button) */
  hasDenyFeedback?: boolean
  /** When true, hide approve/deny buttons but keep approval content visible */
  isActionsHidden?: boolean
  /** Raw suggestions value from approvals.suggestions (jsonb or legacy stringified JSON) */
  suggestions?: unknown
  /** Called with the user-selected subset of parsed suggestions */
  onApproveWithSuggestions?: (applied: PermissionUpdate[]) => void
}

// The port of `ApprovalWrapper`, which was a fragment when nothing is pending: it returns the nodes the caller spreads into
// its own `.children(...)`. The callbacks are the messages the buttons send. Clicks inside the actions row stay off the
// ancestors because handlers go to the innermost element only.
// `ApprovalWrapper(h, { approvalStatus, children: [content], onApprove: ClickedApprove(), onStartDeny: ClickedDeny(), ... })`.
// A mousedown's `preventDefault` on Deny and Cancel keeps the focus where it was, as in React.
export const ApprovalWrapper = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: Omit<
    ApprovalWrapperProps,
    'children' | 'onApprove' | 'onStartDeny' | 'onCancelDeny' | 'onSubmitDeny' | 'onApproveWithSuggestions'
  > & {
    readonly children: C
    readonly onApprove: NoInfer<Msg>
    readonly onStartDeny: NoInfer<Msg>
    readonly onCancelDeny?: NoInfer<Msg> | undefined
    readonly onSubmitDeny?: NoInfer<Msg> | undefined
    readonly onApproveWithSuggestions?: ((applied: PermissionUpdate[]) => NoInfer<Msg>) | undefined
  },
) => {
  const {
    approvalStatus,
    children,
    onApprove,
    onStartDeny,
    onCancelDeny,
    onSubmitDeny,
    isApproving = false,
    isDenying = false,
    hasDenyFeedback = false,
    isActionsHidden = false,
    suggestions,
    onApproveWithSuggestions,
  } = input
  const approvableSuggestions = (parseSuggestions(suggestions) ?? []).filter(
    (suggestion) => suggestion.type !== 'setMode',
  )
  if (approvalStatus !== 'pending') {
    return children
  }

  const denyingButtons = [
    Button(h, { size: 'sm', variant: 'destructive', class: 'cursor-pointer' })
      .disabled(!hasDenyFeedback)
      .on('click', () => onSubmitDeny)
      .children(
        Icon(h, 'MessageCircleX', MessageCircleX, { class: 'w-3 h-3 mr-1' }),
        'DENY',
        KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('⌘+ENTER'),
      ),
    Button(h, { size: 'sm', variant: 'outline', class: 'cursor-pointer' })
      .on('click', () => onCancelDeny)
      .on('mousedown', () => undefined, { preventDefault: 'always' })
      .children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
  ]

  const normalButtons = [
    Button(h, { size: 'sm', variant: isApproving ? 'outline' : 'default', class: 'cursor-pointer' })
      .disabled(isApproving)
      .on('click', () => onApprove)
      .children(
        isApproving
          ? [Icon(h, 'LoaderCircle', Loader2, { class: 'w-3 h-3 mr-1 animate-spin' }), 'Approving...']
          : ['Approve', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('A')],
      ),
    Button(h, { size: 'sm', variant: 'destructive', class: 'cursor-pointer' })
      .on('click', () => onStartDeny)
      .on('mousedown', () => undefined, { preventDefault: 'always' })
      .children('Deny', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('D')),
    onApproveWithSuggestions && approvableSuggestions.length > 0
      ? Tooltip(h, {
          props: {},
          view: (tooltip) =>
            TooltipTrigger(
              tooltip,
              Button(h, { size: 'sm', variant: 'outline', class: 'cursor-pointer' })
                .disabled(isApproving)
                .on('click', () => onApproveWithSuggestions(approvableSuggestions)),
            ).children(
              "APPROVE & DON'T ASK AGAIN",
              KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('L'),
              TooltipContent(h, tooltip, {
                class: 'max-w-md text-left',
                children: [
                  h.ul.class('list-disc space-y-1 pl-4').children(
                    approvableSuggestions.map((suggestion, index) =>
                      h.li
                        .key(String(index))
                        .class('[&_.prose-terminal]:pb-0 [&_.prose-terminal_p]:m-0 [&_.prose-terminal_p]:inline')
                        .children(
                          MarkdownRenderer(h, {
                            key: String(index),
                            props: { content: formatSuggestionLabel(suggestion) },
                          }),
                        ),
                    ),
                  ),
                ],
              }),
            ),
        })
      : null,
  ]

  return [
    h.div
      .class('space-y-3')
      .children(
        children,
        isActionsHidden
          ? null
          : h.div
              .on('click', () => undefined)
              .children(h.div.class('flex gap-2').children(isDenying ? denyingButtons : normalButtons)),
      ),
  ]
}
