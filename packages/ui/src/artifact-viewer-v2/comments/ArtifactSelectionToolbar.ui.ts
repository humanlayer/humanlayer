import type { Html } from '@effect/ui/html'
import { Check, MessageSquarePlus, Trash2, X } from 'lucide'

import { Button } from '../../components/button.ui'
import { KeyboardShortcut } from '../../components/keyboard-shortcut.ui'
import { Icon } from '../../effect-ui/icon'
import { SelectionToolbar } from '../toolbar/SelectionToolbar.ui'
import { APPROVE_ACTION, DELETE_ACTION } from '../toolbar/review-actions'

/**
 * Floating selection actions for an active precise/keyboard range or clicked
 * block: Comment, Approve, Deny, and Dismiss, in that order. Draws nothing
 * without a `selectionToolbar`. Approve/Deny send the same message the `a`/`d`
 * hotkeys do. A view function: the callbacks return the caller's messages.
 */
export const ArtifactSelectionToolbar = <Msg>(
  h: Html.H<Msg>,
  input: {
    // A `DOMRect` fits: the toolbar reads four fields of it.
    readonly selectionToolbar: {
      readonly rect: { readonly top: number; readonly left: number; readonly width: number; readonly right: number }
    } | null
    readonly commentSelection: () => NoInfer<Msg> | undefined
    readonly dismissSelection: () => NoInfer<Msg> | undefined
    readonly submitVerdict: (kind: 'deletion' | 'approval') => NoInfer<Msg> | undefined
  },
) => {
  if (!input.selectionToolbar) {
    return h.text('')
  }
  return SelectionToolbar(h, {
    rect: input.selectionToolbar.rect,
    children: [
      Button(h, { variant: 'ghost', size: 'sm' })
        .on('click', () => input.commentSelection())
        .children(
          Icon(h, 'MessageSquarePlus', MessageSquarePlus, { class: 'mr-1 h-3.5 w-3.5' }),
          'Comment',
          KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('C'),
        ),
      Button(h, { variant: 'ghost', size: 'sm' })
        .on('click', () => input.submitVerdict('approval'))
        .children(
          Icon(h, 'Check', Check, { class: 'mr-1 h-3.5 w-3.5' }),
          APPROVE_ACTION.label,
          KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(APPROVE_ACTION.hotkey.toUpperCase()),
        ),
      Button(h, { variant: 'ghost', size: 'sm', class: 'text-destructive hover:text-destructive' })
        .on('click', () => input.submitVerdict('deletion'))
        .children(
          Icon(h, 'Trash2', Trash2, { class: 'mr-1 h-3.5 w-3.5' }),
          DELETE_ACTION.label,
          KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(DELETE_ACTION.hotkey.toUpperCase()),
        ),
      Button(h, { variant: 'ghost', size: 'icon' })
        .attr('aria-label', 'Dismiss selection')
        .on('click', () => input.dismissSelection())
        .children(Icon(h, 'X', X, { class: 'h-3.5 w-3.5' })),
    ],
  })
}
