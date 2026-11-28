import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarRoot,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from '../menubar.ui'

const fileItems = [
  { value: 'new', label: 'New' },
  { value: 'open', label: 'Open' },
  { value: 'locked', label: 'Locked', disabled: true },
  { value: 'wrap', label: 'Wrap lines', checked: true },
  { value: 'share', label: 'Share' },
]
const shareItems = [{ value: 'email', label: 'Email' }]
const viewItems = [
  { value: 'small', label: 'Small', checked: false },
  { value: 'large', label: 'Large', checked: true },
]

const menuEvents = { Picked: () => undefined }
const subEvents = { RequestedOpen: () => undefined, RequestedClose: () => undefined, Picked: () => undefined }

export const MenubarPairDemo = Html.component({
  name: 'MenubarPairDemo',
  // `popupFirst` draws a menu's popup before its trigger, as a consumer does. After it, the gate's first `-trigger` in a story with an
  // open submenu is the menu's trigger, as it is when Radix portals the popup to <body>.
  props: Schema.Struct({ popupFirst: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { popupFirst } = h.props
    return h.div.class('p-24').children(
      Menubar(h, {
        key: 'bar',
        props: {},
        onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined },
        view: (menubar) =>
          MenubarRoot(h, menubar).children(
            MenubarMenu(h, {
              key: 'file',
              props: { value: 'file', items: fileItems },
              onEmit: menuEvents,
              view: (file) => {
                const content = MenubarContent(h, file, {
                  children: [
                    MenubarItem(h, file, { value: 'new' }).children('New', MenubarShortcut(h).children('⌘N')),
                    MenubarItem(h, file, { value: 'open' }).children('Open'),
                    MenubarItem(h, file, { value: 'locked' }).children('Locked'),
                    MenubarSeparator(h, file),
                    MenubarCheckboxItem(h, file, { value: 'wrap', children: ['Wrap lines'] }),
                    MenubarSeparator(h, file),
                    MenubarSub(h, {
                      key: 'share',
                      props: { parentItem: 'share', items: shareItems },
                      onEmit: subEvents,
                      view: (share) =>
                        h.div.class('contents').children(
                          MenubarSubTrigger(h, file, share, { value: 'share', children: ['Share'] }),
                          MenubarSubContent(h, share, {
                            children: [MenubarItem(h, share, { value: 'email' }).children('Email')],
                          }),
                        ),
                    }),
                  ],
                })
                const trigger = MenubarTrigger(h, file).children('File')
                return h.div.class('contents').children(popupFirst ? [content, trigger] : [trigger, content])
              },
            }),
            MenubarMenu(h, {
              key: 'view',
              props: { value: 'view', items: viewItems },
              onEmit: menuEvents,
              view: (view) => {
                const content = MenubarContent(h, view, {
                  children: [
                    MenubarRadioGroup(h, view).children(
                      MenubarRadioItem(h, view, { value: 'small', children: ['Small'] }),
                      MenubarRadioItem(h, view, { value: 'large', children: ['Large'] }),
                    ),
                  ],
                })
                const trigger = MenubarTrigger(h, view).children('View')
                return h.div.class('contents').children(popupFirst ? [content, trigger] : [trigger, content])
              },
            }),
          ),
      }),
    )
  },
})
