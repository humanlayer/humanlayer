import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Cloud } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '../context-menu.ui'
import { renderSessionStatusIndicator, UnreadBullet } from './status-indicators.ui'
import type { SidebarSession } from './types'

const TIME_CELL = 'text-[10px] text-muted-foreground tabular-nums text-right'

const RENAME = 'rename'
const COPY_DEEP_LINK = 'copy-deep-link'
const ARCHIVE = 'archive'

export const SessionRowProps = Schema.Struct({
  session: opaque<SidebarSession>(),
  isSelected: Schema.Boolean,
  isFocused: Schema.Boolean,
  nested: Schema.Boolean,
  projectTree: Schema.optional(Schema.Boolean),
  // Show a cloud icon at the right edge of the name cell (session runs on a non-colocated host)
  showHostIndicator: Schema.optional(Schema.Boolean),
  // The React `onArchive` prop was optional: the Archive item is drawn only when it was given.
  canArchive: Schema.optional(Schema.Boolean),
})

export const SessionRowEvents = UiSchema.TaggedEnum({
  Selected: {},
  Renamed: {},
  CopiedDeepLink: {},
  Archived: {},
})

const SessionRowMessage = UiSchema.TaggedEnum({
  ClickedSessionRow: {},
  PickedSessionRowMenuItem: { value: Schema.String },
})

const paddingClasses = (projectTree: boolean, nested: boolean) => {
  if (projectTree) {
    return nested ? 'pl-16 py-1' : 'pl-10 py-1'
  }
  return nested ? 'pl-14' : 'pl-10'
}

const menuItems = (canArchive: boolean) => [
  { value: RENAME, label: 'Rename session' },
  { value: COPY_DEEP_LINK, label: 'Copy session deep link' },
  ...(canArchive ? [{ value: ARCHIVE, label: 'Archive' }] : []),
]

// Draw it as `SessionRow(h, { key, props: { session, isSelected, isFocused, nested, projectTree?, showHostIndicator?, canArchive? },
// onEmit: { Selected, Renamed, CopiedDeepLink, Archived } })`; `key` is needed for each row of a list. The root is the `<li>`.
export const SessionRow = Html.component({
  name: 'SessionRow',
  props: SessionRowProps,
  model: Schema.Struct({}),
  message: SessionRowMessage,
  events: SessionRowEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedSessionRow: ($) => $.emit(SessionRowEvents.Selected()),
    PickedSessionRowMenuItem: ($, { value }) => {
      switch (value) {
        case RENAME:
          return $.emit(SessionRowEvents.Renamed())
        case COPY_DEEP_LINK:
          return $.emit(SessionRowEvents.CopiedDeepLink())
        case ARCHIVE:
          return $.emit(SessionRowEvents.Archived())
        default:
          return $.model
      }
    },
  },
  view: (h) => {
    const { session, isSelected, isFocused, nested, projectTree = false, showHostIndicator, canArchive = false } = h.props
    const indicator = renderSessionStatusIndicator(h, session.status)

    return ContextMenu(h, {
      key: 'menu',
      props: { items: menuItems(canArchive) },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => undefined,
        Picked: ({ value }) => SessionRowMessage.PickedSessionRowMenuItem({ value }),
      },
      view: (menu) =>
        h.li.class('flex').children(
          ContextMenuContent(h, menu, {
            class: 'w-fit',
            children: [
              ContextMenuItem(h, menu, { value: RENAME, class: 'whitespace-nowrap' }).children('Rename session'),
              ContextMenuSeparator(h, menu),
              ContextMenuItem(h, menu, { value: COPY_DEEP_LINK, class: 'whitespace-nowrap' }).children(
                'Copy session deep link',
              ),
              canArchive && ContextMenuSeparator(h, menu),
              canArchive && ContextMenuItem(h, menu, { value: ARCHIVE, class: 'whitespace-nowrap' }).children('Archive'),
            ],
          }),
          ContextMenuTrigger(
            h,
            menu,
            h.button
              .attr('type', 'button')
              .on('click', SessionRowMessage.ClickedSessionRow())
              .attrs({
                'aria-current': isSelected ? 'page' : undefined,
                'data-active': isSelected ? 'true' : undefined,
                'data-sidebar-session-id': session.id,
              })
              .class(
                cn(
                  'grid min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pr-2 text-left',
                  paddingClasses(projectTree, nested),
                  'grid-cols-[minmax(0,1fr)_14px_2.25rem]',
                  'border-r-2 border-r-transparent',
                  'outline-hidden ring-sidebar-ring focus-visible:ring-2 focus-visible:ring-inset',
                  'transition-colors hover:bg-sidebar-accent',
                  isSelected && 'border-r-[var(--terminal-accent)] bg-sidebar-accent',
                  isFocused && 'bg-accent/10',
                ),
              )
              .children(
                h.span
                  .class('flex min-w-0 items-center gap-1')
                  .children(
                    h.span
                      .class(
                        cn('truncate', projectTree ? 'text-sm font-normal text-sidebar-foreground' : 'text-xs'),
                      )
                      .children(session.name),
                    showHostIndicator
                      ? Icon(h, 'Cloud', Cloud, { class: 'ml-auto h-3 w-3 shrink-0 text-muted-foreground' }).attrs({
                          'aria-label': 'Remote host',
                          'aria-hidden': undefined,
                        })
                      : undefined,
                  ),
                h.span
                  .class('flex h-3.5 w-3.5 items-center justify-center')
                  .children(indicator ?? (session.isUnread ? UnreadBullet(h) : undefined)),
                h.span.class(TIME_CELL).children(session.createdAt ?? ''),
              ),
          ),
        ),
    })
  },
})
