import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { TaskViewControls } from '../task-view-controls'
import type { UserOption } from '../user-multi-select'
import { TaskViewControlsPairDemo } from './task-view-controls.pair.ui'

const meta = { title: 'Ports/TaskViewControls', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const USERS: UserOption[] = [
  { id: 'u-dw', name: 'Dexter Williams', initials: 'DW' },
  { id: 'u-kh', name: 'Kyle Henderson', initials: 'KH' },
  { id: 'u-jm', name: 'Jamie Mitchell', initials: 'JM' },
]

const none = () => {}

const listEverything = { layout: 'list', mode: 'everything', selectedIds: [], users: USERS, taskCount: 12, grouped: true } as const
const boardMine = { layout: 'board', mode: 'mine', selectedIds: [], users: USERS, taskCount: 1, grouped: false } as const
const selected = { ...listEverything, selectedIds: ['u-dw', 'u-kh'], grouped: false } as const

const reactProps = (state: typeof listEverything | typeof boardMine) => ({
  ...state,
  selectedIds: new Set<string>(state.selectedIds),
  users: [...state.users],
  onLayoutChange: none,
  onModeChange: none,
  onSelectionChange: none,
  onGroupedChange: none,
})

export const ReactListEverything: Story = { render: () => <TaskViewControls {...reactProps(listEverything)} /> }
export const PortListEverything: Story = { render: () => <Island component={TaskViewControlsPairDemo} props={listEverything} /> }

export const ReactBoardMine: Story = { render: () => <TaskViewControls {...reactProps(boardMine)} /> }
export const PortBoardMine: Story = { render: () => <Island component={TaskViewControlsPairDemo} props={boardMine} /> }

export const ReactSelectedUsers: Story = { render: () => <TaskViewControls {...reactProps(selected)} /> }
export const PortSelectedUsers: Story = { render: () => <Island component={TaskViewControlsPairDemo} props={selected} /> }
