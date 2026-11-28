import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { cn } from '../../lib/utils'
import { buttonVariants } from '../button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../dropdown-menu.ui'

const DemoMessage = UiSchema.TaggedEnum({
  PickedDemoItem: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
})

const DemoModel = Schema.Struct({ wrap: Schema.Boolean, theme: Schema.String })

const subItems = [
  { value: 'email', label: 'Email' },
  { value: 'message', label: 'Message' },
]

// One menu with every part, drawn from the port. `initiallyOpen` seeds a controlled open menu.
export const DropdownMenuDemo = Html.component({
  name: 'DropdownMenuDemo',
  props: Schema.Struct({
    open: Schema.optional(Schema.Boolean),
    sub: Schema.optional(Schema.Literals(['none', 'closed', 'open'])),
  }),
  model: DemoModel,
  message: DemoMessage,
}).make({
  init: () => ({ wrap: true, theme: 'dark' }),
  update: {
    PickedDemoItem: ($, { value, checked }) => {
      if (value === 'wrap') {
        return $.evolve({ wrap: checked === true })
      }
      if (value === 'light' || value === 'dark') {
        return $.evolve({ theme: value })
      }
      return $.model
    },
  },
  view: (h, model) => {
    const onEmit = {
      RequestedOpen: () => undefined,
      RequestedClose: () => undefined,
      Picked: ({ value, checked }: { readonly value: string; readonly checked?: boolean | undefined }) =>
        DemoMessage.PickedDemoItem({ value, checked }),
    }
    const subMode = h.props.sub ?? 'closed'
    return DropdownMenu(h, {
      props: {
        open: h.props.open,
        items: [
          { value: 'profile', label: 'Profile' },
          { value: 'settings', label: 'Settings' },
          { value: 'billing', label: 'Billing', disabled: true },
          { value: 'inset', label: 'Inset item' },
          { value: 'wrap', label: 'Wrap lines', checked: model.wrap },
          { value: 'light', label: 'Light', checked: model.theme === 'light' },
          { value: 'dark', label: 'Dark', checked: model.theme === 'dark' },
          ...(subMode === 'none' ? [] : [{ value: 'share', label: 'Share' }]),
          { value: 'delete', label: 'Delete' },
        ],
      },
      onEmit,
      view: (menu) =>
        h.div.class('p-8').children(
          DropdownMenuContent(h, menu, {
            children: [
              DropdownMenuLabel(h).children('My account'),
              DropdownMenuSeparator(h, menu),
              DropdownMenuGroup(h).children(
                DropdownMenuItem(h, menu, { value: 'profile', children: ['Profile', DropdownMenuShortcut(h).children('⇧P')] }),
                DropdownMenuItem(h, menu, { value: 'settings', children: ['Settings'] }),
                DropdownMenuItem(h, menu, { value: 'billing', children: ['Billing'] }),
                DropdownMenuItem(h, menu, { value: 'inset', inset: true, children: ['Inset item'] }),
              ),
              DropdownMenuSeparator(h, menu),
              DropdownMenuCheckboxItem(h, menu, { value: 'wrap', checked: model.wrap, children: ['Wrap lines'] }),
              DropdownMenuSeparator(h, menu),
              DropdownMenuRadioGroup(h, menu).children(
                DropdownMenuRadioItem(h, menu, { value: 'light', checked: model.theme === 'light', children: ['Light'] }),
                DropdownMenuRadioItem(h, menu, { value: 'dark', checked: model.theme === 'dark', children: ['Dark'] }),
              ),
              DropdownMenuSeparator(h, menu),
              subMode === 'none'
                ? undefined
                : DropdownMenuSub(h, {
                key: 'share',
                props: { items: subItems, parentItem: 'share', open: subMode === 'open' ? true : undefined },
                onEmit,
                view: (sub) =>
                  h.div.children(
                    DropdownMenuSubTrigger(h, menu, sub, { value: 'share', children: ['Share'] }),
                    DropdownMenuSubContent(h, sub, {
                      children: [
                        DropdownMenuItem(h, sub, { value: 'email', children: ['Email'] }),
                        DropdownMenuItem(h, sub, { value: 'message', children: ['Message'] }),
                      ],
                    }),
                  ),
              }),
              DropdownMenuItem(h, menu, { value: 'delete', variant: 'destructive', children: ['Delete'] }),
            ],
          }),
          DropdownMenuTrigger(
            menu,
            h.button.attrs({ 'data-slot': 'button', type: 'button' }).class(cn(buttonVariants({ variant: 'outline' }))),
          ).children('Open'),
        ),
    })
  },
})
