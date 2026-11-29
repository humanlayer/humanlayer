import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Plus, Search } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'

// `SidebarHeaderBar(h, { onOpenCommandPalette: ClickedSearch(), onCreateTask: ClickedCreateTask() | undefined, leadingAction: [node] })`.
// data-tauri-drag-region: in the desktop app this row sits at the very top of the window and doubles as the titlebar
// drag handle. The labels collapse in tiers as the sidebar narrows (container queries on the row).
export const SidebarHeaderBar = <Msg, C extends View.Children<Msg> = readonly []>(
  h: Html.H<Msg>,
  input: {
    readonly onOpenCommandPalette: NoInfer<Msg>
    readonly onCreateTask?: NoInfer<Msg> | undefined
    readonly leadingAction?: C | undefined
  },
) => {
  const createTask = Button(h, { type: 'button', size: 'sm', variant: 'default' })
    .attrs({ title: 'Create Task', 'aria-label': 'Create Task' })
    .disabled(input.onCreateTask === undefined)
    .children(
      Icon(h, 'Plus', Plus, { class: 'size-4 @[21.5rem]:hidden' }),
      h.span.class('@max-[21.5rem]:hidden').children('Create Task'),
      KeyboardShortcut(h, { size: 'xs' }).children('T'),
    )
  return h.div
    .attr('data-tauri-drag-region', 'true')
    .class('@container flex h-12 shrink-0 items-center justify-between gap-2 px-4')
    .children(
      input.leadingAction,
      h.div
        .class('flex items-center gap-2')
        .children(
          Button(h, { type: 'button', size: 'sm', variant: 'ghost' })
            .on('click', input.onOpenCommandPalette)
            .children(
              Icon(h, 'Search', Search, { class: 'size-4 @[24rem]:hidden' }),
              h.span.class('@max-[24rem]:hidden').children('Search'),
              KeyboardShortcut(h, { size: 'xs' }).children('⌘+K'),
            ),
          input.onCreateTask === undefined ? createTask : createTask.on('click', input.onCreateTask),
        ),
    )
}
