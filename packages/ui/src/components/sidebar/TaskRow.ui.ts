import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { ChevronRight } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Collapsible, CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from '../collapsible.ui'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../context-menu.ui'
import { SessionLabelBadge } from '../session-label-badge.ui'
import { renderTaskStatusIndicator, UnreadBullet } from './status-indicators.ui'
import type { SidebarTask } from './types'

const ROW_BASE = cn(
  'flex-1 min-w-0 grid items-center gap-2 px-2 py-1.5 text-left',
  'grid-cols-[minmax(0,1fr)_auto_14px_2.25rem]',
  'outline-hidden ring-sidebar-ring focus-visible:ring-2 focus-visible:ring-inset',
  'hover:bg-sidebar-accent transition-colors cursor-pointer',
)
const ROW_SELECTED = 'bg-sidebar-accent'
const TIME_CELL = 'text-[10px] text-muted-foreground tabular-nums text-right'

const CREATE_SESSION = 'create-session'
const RENAME = 'rename'
const OPEN_PERMISSIONS = 'open-permissions'
const COPY_DEEP_LINK = 'copy-deep-link'
const ARCHIVE = 'archive'

export interface TaskRowInput<Msg> {
  /** Needed when a view draws more than one task row: it keys the row's context menu. */
  readonly key?: string | undefined
  readonly task: SidebarTask
  readonly isSelected: boolean
  readonly isFocused: boolean
  readonly showTaskPhaseLabels: boolean
  readonly showTaskStatusIndicator: boolean
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => NoInfer<Msg>
  readonly onSelect: NoInfer<Msg>
  /** Opens a new session draft for this task. */
  readonly onCreateSession: NoInfer<Msg>
  readonly onRename: NoInfer<Msg>
  readonly onOpenPermissions: NoInfer<Msg>
  readonly onCopyDeepLink: NoInfer<Msg>
  readonly onArchive?: NoInfer<Msg> | undefined
  readonly children: View.Children<Msg>
  /** Opt-in hierarchy and row-local hover styling for the project sidebar. */
  readonly projectTree?: boolean | undefined
  readonly leadingIcon?: View.Content<Msg> | undefined
  readonly wrapRow?: ((row: View.Content<Msg>) => View.Content<Msg>) | undefined
}

// Draw it as `TaskRow(h, { key: task.id, task, isSelected, isFocused, showTaskPhaseLabels, showTaskStatusIndicator, open, onOpenChange: (open) => Msg,
// onSelect: Msg, onCreateSession: Msg, onRename: Msg, onOpenPermissions: Msg, onCopyDeepLink: Msg, onArchive?: Msg, projectTree?, leadingIcon?, wrapRow?, children: [sessionRows] })`.
// The root is the `<li>`. The session rows go in `children`; they are drawn only while the task is open, as Radix's CollapsibleContent did.
export const TaskRow = <Msg>(h: Html.H<Msg>, input: TaskRowInput<Msg>) => {
  const {
    task,
    isSelected,
    isFocused,
    showTaskPhaseLabels,
    showTaskStatusIndicator,
    open,
    onOpenChange,
    onSelect,
    onCreateSession,
    onRename,
    onOpenPermissions,
    onCopyDeepLink,
    onArchive,
    projectTree = false,
    leadingIcon,
    wrapRow = (row: View.Content<Msg>) => row,
  } = input
  const hasSessions = task.sessions.length > 0
  const statusIndicator = showTaskStatusIndicator ? renderTaskStatusIndicator(h, task.status) : null
  const showUnreadBullet = showTaskStatusIndicator && task.isUnread === true
  const taskPhaseLabel = showTaskPhaseLabels ? task.label : undefined
  const effectiveOpen = projectTree ? open && hasSessions : open
  const canArchive = onArchive !== undefined

  const messageOf = (value: string) => {
    switch (value) {
      case CREATE_SESSION:
        return onCreateSession
      case RENAME:
        return onRename
      case OPEN_PERMISSIONS:
        return onOpenPermissions
      case COPY_DEEP_LINK:
        return onCopyDeepLink
      case ARCHIVE:
        return onArchive
      default:
        return undefined
    }
  }

  // The kit's trigger part types its result loosely: naming it keeps the requirement type exact.
  const toggle = (collapsible: Parameters<typeof CollapsibleTrigger>[0]): View.Content<Msg> =>
    hasSessions
      ? CollapsibleTrigger(
          collapsible,
          h.button
            .attrs({ type: 'button', 'aria-label': `Toggle sessions for ${task.name}` })
            .class(
              cn(
                'flex shrink-0 items-center justify-center text-muted-foreground outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-inset',
                projectTree ? 'w-4' : 'w-6',
              ),
            ),
        ).children(
          Icon(h, 'ChevronRight', ChevronRight, {
            class: 'size-3 transition-transform duration-150 group-data-[state=open]/collapsible:rotate-90',
          }),
        )
      : h.span.attr('aria-hidden', 'true').class(cn('shrink-0', projectTree ? 'w-4' : 'w-6'))

  const sessionList = (collapsible: Parameters<typeof CollapsibleContent>[0]): View.Content<Msg> | undefined =>
    hasSessions
      ? CollapsibleContent(collapsible, h.div)?.children(
          effectiveOpen ? h.ul.class('flex flex-col').children(input.children) : undefined,
        )
      : undefined

  const items = [
    { value: CREATE_SESSION, label: 'Create Session' },
    { value: RENAME, label: 'Rename task' },
    { value: OPEN_PERMISSIONS, label: 'Manage permissions' },
    { value: COPY_DEEP_LINK, label: 'Copy task deep link' },
    ...(canArchive ? [{ value: ARCHIVE, label: 'Archive' }] : []),
  ]

  return ContextMenu(h, {
    key: input.key ?? 'task-menu',
    props: { items },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => undefined,
      Picked: ({ value }) => messageOf(value),
    },
    view: (menu) =>
      Collapsible(h, {
        key: 'collapsible',
        props: { open: effectiveOpen },
        onEmit: { Toggled: ({ open: next }) => onOpenChange(next) },
        view: (collapsible) =>
          CollapsibleRoot(collapsible, h.li.class('group/collapsible flex flex-col')).children(
            ContextMenuContent(h, menu, {
              class: 'w-fit',
              children: [
                ContextMenuItem(h, menu, { value: CREATE_SESSION, class: 'whitespace-nowrap' }).children(
                  'Create Session',
                ),
                ContextMenuSeparator(h, menu),
                ContextMenuItem(h, menu, { value: RENAME, class: 'whitespace-nowrap' }).children('Rename task'),
                ContextMenuItem(h, menu, { value: OPEN_PERMISSIONS, class: 'whitespace-nowrap' }).children(
                  'Manage permissions',
                ),
                ContextMenuSeparator(h, menu),
                ContextMenuItem(h, menu, { value: COPY_DEEP_LINK, class: 'whitespace-nowrap' }).children(
                  'Copy task deep link',
                ),
                canArchive && ContextMenuSeparator(h, menu),
                canArchive && ContextMenuItem(h, menu, { value: ARCHIVE, class: 'whitespace-nowrap' }).children('Archive'),
              ],
            }),
            ContextMenuTrigger(
              h,
              menu,
              h.div
                .attr('data-sidebar-task-header', task.id)
                .class(
                  cn(
                    'w-full',
                    projectTree && 'group/task-row border-r-2 border-r-transparent hover:bg-sidebar-accent',
                    projectTree && isSelected && 'border-r-[var(--terminal-accent)] bg-sidebar-accent',
                    projectTree && isFocused && 'bg-accent/10',
                  ),
                )
                .children(
                  wrapRow(
                    h.div
                      .class(cn('flex w-full items-stretch', projectTree && 'pl-6'))
                      .children(
                        toggle(collapsible),
                        h.button
                          .attr('type', 'button')
                          .on('click', onSelect)
                          .attrs({
                            'aria-current': isSelected ? 'page' : undefined,
                            'data-active': isSelected ? 'true' : undefined,
                            'data-sidebar-task-id': task.id,
                          })
                          .class(
                            cn(
                              ROW_BASE,
                              projectTree ? 'py-1 pr-2 pl-1' : 'border-r-2 border-r-transparent',
                              !projectTree && isSelected && `${ROW_SELECTED} border-r-[var(--terminal-accent)]`,
                              !projectTree && isFocused && 'bg-accent/10',
                            ),
                          )
                          .children(
                            h.span
                              .class(
                                cn(
                                  leadingIcon ? 'flex min-w-0 items-center gap-1.5' : 'truncate',
                                  projectTree ? 'text-sm font-normal text-sidebar-foreground' : 'text-xs',
                                ),
                              )
                              .children(leadingIcon, leadingIcon ? h.span.class('truncate').children(task.name) : task.name),
                            h.span
                              .class('flex min-w-0 items-center justify-end gap-1.5')
                              .children(taskPhaseLabel ? SessionLabelBadge(h, { label: taskPhaseLabel }) : undefined),
                            h.span
                              .class('flex h-3.5 w-3.5 items-center justify-center')
                              .children(statusIndicator ?? (showUnreadBullet ? UnreadBullet(h) : undefined)),
                            h.span.class(TIME_CELL).children(task.createdAt ?? ''),
                          ),
                      ),
                  ),
                ),
            ),
            sessionList(collapsible),
          ),
      }),
  })
}
