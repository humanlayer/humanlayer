import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { MenuItem } from '@effect/ui-kit/Menu'
import { Schema } from 'effect'
import { ChevronDown, OctagonX, Send } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../dropdown-menu.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'

export const QueueSplitButtonProps = Schema.Struct({
  disabled: Schema.optional(Schema.Boolean),
  queueShortcut: Schema.optional(Schema.String),
  interruptShortcut: Schema.optional(Schema.String),
  interruptAndSendShortcut: Schema.optional(Schema.String),
  class: Schema.optional(Schema.String),
})

export const QueueSplitButtonEvents = UiSchema.TaggedEnum({
  RequestedQueue: {},
  RequestedInterrupt: {},
  RequestedInterruptAndSend: {},
})

const QueueSplitButtonMessage = UiSchema.TaggedEnum({
  ClickedQueue: {},
  PickedQueueMenuAction: { value: Schema.String },
})

const INTERRUPT_AND_SEND = 'interrupt-and-send'
const INTERRUPT = 'interrupt'

const MENU_ITEMS: ReadonlyArray<MenuItem> = [
  { value: INTERRUPT_AND_SEND, label: 'Interrupt & Send' },
  { value: INTERRUPT, label: 'Interrupt' },
]

const DESTRUCTIVE_ITEM_CLASS =
  'text-destructive [&_svg]:!text-destructive focus:!bg-destructive focus:!text-background focus:[&_svg]:!text-background'

// Draw it as `QueueSplitButton(h, { props: { disabled?, class?, ...shortcuts }, onEmit: { RequestedQueue: () => msg, ... } })`.
export const QueueSplitButton = Html.component({
  name: 'QueueSplitButton',
  props: QueueSplitButtonProps,
  model: Schema.Struct({}),
  message: QueueSplitButtonMessage,
  events: QueueSplitButtonEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedQueue: ($) => $.emit(QueueSplitButtonEvents.RequestedQueue()),
    PickedQueueMenuAction: ($, { value }) => {
      if (value === INTERRUPT_AND_SEND) {
        return $.emit(QueueSplitButtonEvents.RequestedInterruptAndSend())
      }
      if (value === INTERRUPT) {
        return $.emit(QueueSplitButtonEvents.RequestedInterrupt())
      }
      return $.model
    },
  },
  view: (h) => {
    const {
      disabled,
      queueShortcut = '⌘+Enter',
      interruptShortcut = 'Ctrl+C',
      interruptAndSendShortcut = 'Ctrl+Enter',
    } = h.props
    const isDisabled = disabled === true

    return DropdownMenu(h, {
      props: { items: MENU_ITEMS, align: 'end' },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => undefined,
        Picked: ({ value }) => QueueSplitButtonMessage.PickedQueueMenuAction({ value }),
      },
      view: (menu) =>
        h.div
          .attrs({ role: 'group', 'aria-label': 'Queue actions' })
          .class(cn('flex items-stretch', h.props.class))
          .children(
            Button(h, { variant: 'default', class: 'h-auto py-0.5 px-2 text-xs' })
              .disabled(isDisabled)
              .attr('aria-label', 'Queue')
              .on('click', QueueSplitButtonMessage.ClickedQueue())
              .children(
                Icon(h, 'Send', Send, { class: 'session-composer-primary-action-icon h-3.5 w-3.5 mr-1' }),
                h.span.class('session-composer-primary-action-label').children('Queue'),
                KeyboardShortcut(h, { size: 'xs', class: 'session-composer-primary-action-shortcut ml-1' }).children(
                  queueShortcut,
                ),
              ),
            DropdownMenuContent(h, menu, {
              class: 'min-w-[200px]',
              children: [
                DropdownMenuItem(h, menu, {
                  value: INTERRUPT_AND_SEND,
                  class: DESTRUCTIVE_ITEM_CLASS,
                  children: [
                    Icon(h, 'Send', Send, { class: 'h-3.5 w-3.5' }),
                    h.span.children('Interrupt & Send'),
                    KeyboardShortcut(h, { size: 'xs', class: 'ml-auto' }).children(interruptAndSendShortcut),
                  ],
                }),
                DropdownMenuSeparator(h, menu),
                DropdownMenuItem(h, menu, {
                  value: INTERRUPT,
                  class: DESTRUCTIVE_ITEM_CLASS,
                  children: [
                    Icon(h, 'OctagonX', OctagonX, { class: 'h-3.5 w-3.5' }),
                    h.span.children('Interrupt'),
                    KeyboardShortcut(h, { size: 'xs', class: 'ml-auto' }).children(interruptShortcut),
                  ],
                }),
              ],
            }),
            DropdownMenuTrigger(
              menu,
              Button(h, { variant: 'default', class: 'h-auto py-0.5 px-1.5 text-xs border-l-0' })
                .disabled(isDisabled)
                .attr('aria-label', 'More queue actions'),
              { disabled: isDisabled },
            ).children(Icon(h, 'ChevronDown', ChevronDown, { class: 'h-3 w-3' })),
          ),
    })
  },
})
