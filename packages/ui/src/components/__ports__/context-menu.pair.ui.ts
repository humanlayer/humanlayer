import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '../context-menu.ui'

const items = [
  { value: 'rename', label: 'Rename' },
  { value: 'inset', label: 'Inset item' },
  { value: 'delete', label: 'Delete' },
  { value: 'disabled', label: 'Disabled', disabled: true },
  { value: 'hidden', label: 'Show hidden', checked: true },
  { value: 'plain', label: 'Plain checkbox', checked: false },
  { value: 'a', label: 'Option A', checked: true },
  { value: 'b', label: 'Option B', checked: false },
  { value: 'more', label: 'More' },
]

const subItems = [{ value: 'sub-one', label: 'Sub item one' }]

const noEvents = {
  RequestedOpen: () => undefined,
  RequestedClose: () => undefined,
  Picked: () => undefined,
}

export const ContextMenuPairDemo = Html.component({
  name: 'ContextMenuPairDemo',
  // `popupFirst` draws the popup before the trigger, as a consumer does. After it, the gate's first `-trigger` in an open story
  // is the button, as it is when Radix portals the popup to <body>; with a submenu drawn it is the submenu's trigger.
  props: Schema.Struct({ submenu: Schema.Boolean, popupFirst: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { submenu, popupFirst } = h.props
    return ContextMenu(h, {
      key: 'menu',
      props: { items },
      onEmit: noEvents,
      view: (contextMenu) => {
        const trigger = ContextMenuTrigger(
          h,
          contextMenu,
          h.button.attr('type', 'button').class('rounded-md border px-6 py-10 text-sm').children('Right click here'),
        )
        const content = ContextMenuContent(h, contextMenu, {
          class: 'w-56',
          children: [
            ContextMenuLabel(h, {}).children('Actions'),
            ContextMenuGroup(h).children(
              ContextMenuItem(h, contextMenu, { value: 'rename' }).children(
                'Rename',
                ContextMenuShortcut(h).children('⌘R'),
              ),
              ContextMenuItem(h, contextMenu, { value: 'inset', inset: true }).children('Inset item'),
              ContextMenuItem(h, contextMenu, { value: 'delete', variant: 'destructive' }).children('Delete'),
              ContextMenuItem(h, contextMenu, { value: 'disabled' }).children('Disabled'),
            ),
            ContextMenuSeparator(h, contextMenu),
            ContextMenuCheckboxItem(h, contextMenu, { value: 'hidden', children: ['Show hidden'] }),
            ContextMenuCheckboxItem(h, contextMenu, { value: 'plain', children: ['Plain checkbox'] }),
            ContextMenuSeparator(h, contextMenu),
            ContextMenuRadioGroup(h, contextMenu).children(
              ContextMenuRadioItem(h, contextMenu, { value: 'a', children: ['Option A'] }),
              ContextMenuRadioItem(h, contextMenu, { value: 'b', children: ['Option B'] }),
            ),
            submenu && ContextMenuSeparator(h, contextMenu),
            submenu &&
              ContextMenuSub(h, {
                key: 'more',
                props: { parentItem: 'more', items: subItems },
                onEmit: noEvents,
                view: (sub) =>
                  h.div.class('contents').children(
                    ContextMenuSubTrigger(h, contextMenu, sub, { value: 'more', children: ['More'] }),
                    ContextMenuSubContent(h, sub, {
                      children: [ContextMenuItem(h, sub, { value: 'sub-one' }).children('Sub item one')],
                    }),
                  ),
              }),
          ],
        })
        return h.div.class('p-24').children(popupFirst ? [content, trigger] : [trigger, content])
      },
    })
  },
})
