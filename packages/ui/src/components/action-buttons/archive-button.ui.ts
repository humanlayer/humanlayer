import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Archive, ArchiveRestore } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'

export const ArchiveButtonProps = Schema.Struct({
  isArchived: Schema.Boolean,
  isActiveSession: Schema.Boolean,
  // Keycaps shown in the tooltip, one `<kbd>` per entry. Defaults to `['e']`.
  shortcutKeys: Schema.optional(Schema.Array(Schema.String)),
})

export const ArchiveButtonEvents = UiSchema.TaggedEnum({ Toggled: {} })

const ArchiveButtonMessage = UiSchema.TaggedEnum({ ClickedArchiveButton: {} })

// Draw it as `ArchiveButton(h, { props: { isArchived, isActiveSession, shortcutKeys? }, onEmit: { Toggled: () => msg } })`.
export const ArchiveButton = Html.component({
  name: 'ArchiveButton',
  props: ArchiveButtonProps,
  model: Schema.Struct({}),
  message: ArchiveButtonMessage,
  events: ArchiveButtonEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedArchiveButton: ($) => $.emit(ArchiveButtonEvents.Toggled()),
  },
  view: (h) => {
    const { isArchived, isActiveSession, shortcutKeys = ['e'] } = h.props
    return Tooltip(h, {
      props: {},
      view: (tooltip) =>
        TooltipTrigger(
          tooltip,
          Button(h, {
            size: 'sm',
            variant: 'ghost',
            class: cn(
              'h-7 px-2',
              isActiveSession &&
                !isArchived && [
                  'text-[var(--terminal-warning)]',
                  'hover:bg-[var(--terminal-warning)]/25',
                  'hover:border-[var(--terminal-warning)]',
                ],
            ),
          }).on('click', ArchiveButtonMessage.ClickedArchiveButton()),
        ).children(
          isArchived
            ? Icon(h, 'ArchiveRestore', ArchiveRestore, { class: 'h-3.5 w-3.5' })
            : Icon(h, 'Archive', Archive, { class: 'h-3.5 w-3.5' }),
          TooltipContent(h, tooltip, {
            children: [
              h.p
                .class('flex items-center gap-1')
                .children(
                  `${isArchived ? 'Unarchive' : 'Archive'} session `,
                  shortcutKeys.map((keycap) => KeyboardShortcut(h).key(keycap).children(keycap)),
                ),
            ],
          }),
        ),
    })
  },
})
