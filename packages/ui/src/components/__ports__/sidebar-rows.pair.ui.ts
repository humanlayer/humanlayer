import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Folder } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { SessionRow } from '../sidebar/SessionRow.ui'
import { SidebarSectionHeader } from '../sidebar/SidebarSectionHeader.ui'
import { TaskRow } from '../sidebar/TaskRow.ui'
import type { SidebarSectionIcon } from '../sidebar/SidebarSectionHeader'
import type { SidebarSession, SidebarTask } from '../sidebar/types'

const SESSIONS: SidebarSession[] = [
  { id: 'session-1', name: 'Implement sidebar shell', status: 'running', createdAt: '4m', isUnread: true },
  { id: 'session-2', name: 'Review task row states', status: 'idle', createdAt: '1h' },
  { id: 'session-3', name: 'Recover quiet session', status: 'lost', createdAt: '11m' },
]

const FULL_TASK: SidebarTask = {
  id: 'task-1',
  name: 'Reduce sidebar prop drilling',
  status: 'running',
  label: { name: 'rpi:implementation', title: 'implementation' },
  sessions: SESSIONS,
  createdAt: '2m',
  isUnread: true,
}

const EMPTY_TASK: SidebarTask = {
  id: 'task-2',
  name: 'Document wired and pure boundaries',
  status: 'idle',
  sessions: [],
  createdAt: '2d',
}

const FAILED_TASK: SidebarTask = {
  id: 'task-3',
  name: 'Reconcile lost sessions',
  status: 'needs_approval',
  label: { name: 'rpi:research', title: 'research' },
  sessions: SESSIONS.slice(0, 1),
  createdAt: '3d',
}

export const pairTask = (name: 'full' | 'empty' | 'failed') => {
  switch (name) {
    case 'full':
      return FULL_TASK
    case 'empty':
      return EMPTY_TASK
    case 'failed':
      return FAILED_TASK
  }
}

export const PAIR_SESSIONS = SESSIONS

export const PAIR_HEADER_ICONS: SidebarSectionIcon[] = [
  'drafts',
  'tasks',
  'projects',
  'standalone',
  'unread',
  'running',
  'interrupt_requested',
  'needs_approval',
  'failed',
  'lost',
  'has_next_step',
  'pending',
  'idle',
  'recent',
]

export const SidebarSectionHeaderPairDemo = Html.component({
  name: 'SidebarSectionHeaderPairDemo',
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({ ClickedSectionHeader: {} }),
}).make({
  init: () => ({}),
  update: { ClickedSectionHeader: ($) => $.model },
  view: (h) =>
    h.div
      .class('w-[320px]')
      .children(
        PAIR_HEADER_ICONS.map((icon, index) =>
          SidebarSectionHeader(h, {
            icon,
            label: icon,
            count: index % 2 === 0 ? index : undefined,
          }).key(icon),
        ),
        SidebarSectionHeader(h, { icon: 'tasks', label: 'Clickable', count: 3, onClick: { _tag: 'ClickedSectionHeader' } }).key('plain'),
      ),
})

export const TaskRowPairProps = Schema.Struct({
  task: Schema.Literals(['full', 'empty', 'failed']),
  isSelected: Schema.Boolean,
  isFocused: Schema.Boolean,
  showTaskPhaseLabels: Schema.Boolean,
  showTaskStatusIndicator: Schema.Boolean,
  defaultOpen: Schema.Boolean,
  projectTree: Schema.Boolean,
  leadingIcon: Schema.Boolean,
  wrapRow: Schema.Boolean,
  canArchive: Schema.Boolean,
})

const TaskRowPairMessage = UiSchema.TaggedEnum({
  ChangedTaskOpen: { open: Schema.Boolean },
  NoticedTaskRowAction: {},
})

export const TaskRowPairDemo = Html.component({
  name: 'TaskRowPairDemo',
  props: TaskRowPairProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: TaskRowPairMessage,
}).make({
  init: ({ props }) => ({ open: props.defaultOpen }),
  update: {
    ChangedTaskOpen: ($, { open }) => $.evolve({ open }),
    NoticedTaskRowAction: ($) => $.model,
  },
  view: (h, model) => {
    const p = h.props
    const task = pairTask(p.task)
    const noop = TaskRowPairMessage.NoticedTaskRowAction()
    return h.div.class('w-[420px]').children(
      h.ul.class('flex flex-col py-1').children(
        TaskRow(h, {
          key: 'task',
          task,
          isSelected: p.isSelected,
          isFocused: p.isFocused,
          showTaskPhaseLabels: p.showTaskPhaseLabels,
          showTaskStatusIndicator: p.showTaskStatusIndicator,
          open: model.open,
          onOpenChange: (open) => TaskRowPairMessage.ChangedTaskOpen({ open }),
          onSelect: noop,
          onCreateSession: noop,
          onRename: noop,
          onOpenPermissions: noop,
          onCopyDeepLink: noop,
          onArchive: p.canArchive ? noop : undefined,
          projectTree: p.projectTree,
          leadingIcon: p.leadingIcon ? Icon(h, 'Folder', Folder, { class: 'size-3.5 shrink-0' }) : undefined,
          wrapRow: p.wrapRow ? (row) => h.div.class('bg-muted/20').children(row) : undefined,
          children: task.sessions.map((session, index) =>
            SessionRow(h, {
              key: session.id,
              props: {
                session,
                isSelected: index === 0,
                isFocused: false,
                nested: true,
                projectTree: p.projectTree,
                showHostIndicator: index === 0,
                canArchive: true,
              },
              onEmit: {
                Selected: () => undefined,
                Renamed: () => undefined,
                CopiedDeepLink: () => undefined,
                Archived: () => undefined,
              },
            }),
          ),
        }),
      ),
    )
  },
})
