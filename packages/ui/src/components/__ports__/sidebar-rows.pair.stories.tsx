import type { Meta, StoryObj } from '@storybook/react'
import { Folder } from 'lucide-react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { SessionRow } from '../sidebar/SessionRow'
import { SidebarSectionHeader } from '../sidebar/SidebarSectionHeader'
import { TaskRow } from '../sidebar/TaskRow'
import {
  PAIR_HEADER_ICONS,
  pairTask,
  SidebarSectionHeaderPairDemo,
  TaskRowPairDemo,
} from './sidebar-rows.pair.ui'

const meta = { title: 'Ports/SidebarRows', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => undefined

export const ReactSectionHeaders: Story = {
  render: () => (
    <div className="w-[320px]">
      {PAIR_HEADER_ICONS.map((icon, index) => (
        <SidebarSectionHeader key={icon} icon={icon} label={icon} count={index % 2 === 0 ? index : undefined} />
      ))}
      <SidebarSectionHeader icon="tasks" label="Clickable" count={3} onClick={noop} />
    </div>
  ),
}

export const PortSectionHeaders: Story = {
  render: () => <Island component={SidebarSectionHeaderPairDemo} props={{}} />,
}

interface ReactTaskProps {
  task: 'full' | 'empty' | 'failed'
  isSelected?: boolean
  isFocused?: boolean
  showTaskPhaseLabels?: boolean
  showTaskStatusIndicator?: boolean
  defaultOpen?: boolean
  projectTree?: boolean
  leadingIcon?: boolean
  wrapRow?: boolean
  canArchive?: boolean
}

function ReactTask({
  task: taskName,
  isSelected = false,
  isFocused = false,
  showTaskPhaseLabels = true,
  showTaskStatusIndicator = true,
  defaultOpen = true,
  projectTree = false,
  leadingIcon = false,
  wrapRow = false,
  canArchive = true,
}: ReactTaskProps) {
  const [open, setOpen] = useState(defaultOpen)
  const task = pairTask(taskName)
  return (
    <div className="w-[420px]">
      <ul className="flex flex-col py-1">
        <TaskRow
          task={task}
          isSelected={isSelected}
          isFocused={isFocused}
          showTaskPhaseLabels={showTaskPhaseLabels}
          showTaskStatusIndicator={showTaskStatusIndicator}
          open={open}
          onOpenChange={setOpen}
          onSelect={noop}
          onCreateSession={noop}
          onRename={noop}
          onOpenPermissions={noop}
          onCopyDeepLink={noop}
          onArchive={canArchive ? noop : undefined}
          projectTree={projectTree}
          leadingIcon={leadingIcon ? <Folder className="size-3.5 shrink-0" /> : undefined}
          wrapRow={wrapRow ? (row) => <div className="bg-muted/20">{row}</div> : undefined}
        >
          {task.sessions.map((session, index) => (
            <SessionRow
              key={session.id}
              session={session}
              isSelected={index === 0}
              isFocused={false}
              nested
              projectTree={projectTree}
              showHostIndicator={index === 0}
              onSelect={noop}
              onRename={noop}
              onCopyDeepLink={noop}
              onArchive={noop}
            />
          ))}
        </TaskRow>
      </ul>
    </div>
  )
}

const portProps = (props: Partial<ReactTaskProps> & Pick<ReactTaskProps, 'task'>) => ({
  isSelected: false,
  isFocused: false,
  showTaskPhaseLabels: true,
  showTaskStatusIndicator: true,
  defaultOpen: true,
  projectTree: false,
  leadingIcon: false,
  wrapRow: false,
  canArchive: true,
  ...props,
})

export const ReactTaskOpen: Story = { render: () => <ReactTask task="full" isSelected /> }
export const PortTaskOpen: Story = {
  render: () => <Island component={TaskRowPairDemo} props={portProps({ task: 'full', isSelected: true })} />,
}

export const ReactTaskClosed: Story = { render: () => <ReactTask task="full" defaultOpen={false} isFocused /> }
export const PortTaskClosed: Story = {
  render: () => (
    <Island component={TaskRowPairDemo} props={portProps({ task: 'full', defaultOpen: false, isFocused: true })} />
  ),
}

export const ReactTaskNoSessions: Story = {
  render: () => <ReactTask task="empty" showTaskPhaseLabels={false} canArchive={false} />,
}
export const PortTaskNoSessions: Story = {
  render: () => (
    <Island
      component={TaskRowPairDemo}
      props={portProps({ task: 'empty', showTaskPhaseLabels: false, canArchive: false })}
    />
  ),
}

export const ReactTaskProjectTree: Story = {
  render: () => <ReactTask task="failed" projectTree isSelected leadingIcon />,
}
export const PortTaskProjectTree: Story = {
  render: () => (
    <Island
      component={TaskRowPairDemo}
      props={portProps({ task: 'failed', projectTree: true, isSelected: true, leadingIcon: true })}
    />
  ),
}

export const ReactTaskWrapped: Story = {
  render: () => <ReactTask task="failed" wrapRow leadingIcon showTaskStatusIndicator={false} />,
}
export const PortTaskWrapped: Story = {
  render: () => (
    <Island
      component={TaskRowPairDemo}
      props={portProps({ task: 'failed', wrapRow: true, leadingIcon: true, showTaskStatusIndicator: false })}
    />
  ),
}
