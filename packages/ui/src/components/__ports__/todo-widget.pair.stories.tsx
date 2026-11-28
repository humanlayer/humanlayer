import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { type Todo, TodoWidget } from '../todo-widget'
import { TodoWidgetEmptyPairDemo, TodoWidgetPairDemo } from './todo-widget.pair.ui'

const meta = { title: 'Ports/TodoWidget', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TODOS: Todo[] = [
  { id: '1', content: 'Research existing implementation', status: 'completed' },
  { id: '2', content: 'Extract EventIcon component', status: 'completed' },
  { id: '3', content: 'Create TodoWidget pure component', status: 'in_progress' },
  { id: '4', content: 'Extract VerticalMinimap', status: 'pending' },
  { id: '5', content: 'Create SidebarWidget wrapper', status: 'pending' },
  {
    content: 'A very long todo item without an id that should wrap onto several lines to show how overflow text is handled',
    status: 'in_progress',
  },
]

const Box = ({ children }: { children: React.ReactNode }) => (
  <div className="w-[300px] h-[400px] border rounded-lg p-3">{children}</div>
)

export const ReactDefault: Story = {
  render: () => (
    <Box>
      <TodoWidget todos={TODOS} />
    </Box>
  ),
}
export const PortDefault: Story = { render: () => <Island component={TodoWidgetPairDemo} props={{}} /> }

export const ReactEmpty: Story = {
  render: () => (
    <Box>
      <TodoWidget todos={[]} className="opacity-90" />
    </Box>
  ),
}
export const PortEmpty: Story = { render: () => <Island component={TodoWidgetEmptyPairDemo} props={{}} /> }
