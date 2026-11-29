import type { Renderer } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Ellipsis, Pencil, Trash2 } from 'lucide'

import { Button } from '../../components/button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu.ui'
import { Icon } from '../../effect-ui/icon'

type DivElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>

// The edit and delete menu of a comment. The popup is drawn in place before the trigger, so the trigger's parent element is passed in:
// `ArtifactCommentActionsMenu(h, { parent: h.div.class('artifact-viewer-v2-comment-actions-slot'), onEdit, onDelete, triggerRef })`.
// React's `onDelete(returnFocusElement)` becomes `triggerRef`: pass an `Html.ref(name, 'button')`, it is set on the trigger, and the caller
// focuses it with `HtmlCommand.focus(triggerRef, ...)` when the delete dialog closes. Give `key` when more than one is drawn in a view.
// Draws nothing with neither `onEdit` nor `onDelete`.
export const ArtifactCommentActionsMenu = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly parent: DivElement<Msg>
    readonly onEdit?: (() => NoInfer<Msg> | undefined) | undefined
    readonly onDelete?: (() => NoInfer<Msg> | undefined) | undefined
    readonly triggerRef?: Renderer.Ref<HTMLButtonElement> | undefined
  },
) => {
  const { onEdit, onDelete } = input
  if (!onEdit && !onDelete) {
    return h.text('')
  }

  return DropdownMenu(h, {
    key: input.key,
    props: {
      items: [...(onEdit ? [{ value: 'edit', label: 'Edit' }] : []), ...(onDelete ? [{ value: 'delete', label: 'Delete' }] : [])],
      align: 'end',
    },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => undefined,
      Picked: ({ value }) => (value === 'edit' ? onEdit?.() : onDelete?.()),
    },
    view: (menu) => {
      const trigger = Button(h, { variant: 'ghost', size: 'icon', class: 'artifact-viewer-v2-comment-actions-trigger' })
        .attr('aria-label', 'Comment actions')
        // React stopped the click and pointer-down here so the thread behind it was not activated: a handler on this element is the only one that hears them.
        .on('click', () => undefined)
        .on('pointerdown', () => undefined)
        .children(Icon(h, 'Ellipsis', Ellipsis))
      return input.parent.children(
        DropdownMenuContent(h, menu, {
          class: 'artifact-viewer-v2-comment-actions-menu',
          children: [
            onEdit
              ? DropdownMenuItem(h, menu, {
                  value: 'edit',
                  children: [Icon(h, 'Pencil', Pencil), 'Edit'],
                })
              : null,
            onDelete && onEdit ? DropdownMenuSeparator(h, menu) : null,
            onDelete
              ? DropdownMenuItem(h, menu, {
                  value: 'delete',
                  variant: 'destructive',
                  children: [Icon(h, 'Trash2', Trash2), 'Delete'],
                })
              : null,
          ],
        }),
        DropdownMenuTrigger(menu, input.triggerRef ? trigger.ref(input.triggerRef) : trigger),
      )
    },
  })
}
