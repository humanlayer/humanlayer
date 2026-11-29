import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { KanbanBoard, KanbanCard, KanbanColumn } from '../kanban/KanbanBoard'
import type { KanbanColumns } from '../kanban/types'
import { KanbanPairDemo, PAIR_KANBAN_COLUMNS } from './kanban.pair.ui'

const meta = { title: 'Ports/Kanban', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const none = () => undefined

const ReactBoard = ({
  columns,
  focusedId,
  withMenu,
}: {
  columns: KanbanColumns
  focusedId?: string
  withMenu?: boolean
}) => (
  <div className="h-screen">
    <KanbanBoard>
      {columns.map((column) => (
        <KanbanColumn key={column.id} title={column.title} count={column.cards.length}>
          {column.cards.map((card) => (
            <KanbanCard
              key={card.id}
              card={card}
              isFocused={card.id === focusedId}
              onClick={none}
              onCreateSession={withMenu ? none : null}
              onForceArchiveTask={withMenu ? none : null}
              onForceRenameTask={null}
              onArchiveTask={withMenu ? none : undefined}
              onCopyTaskUrl={withMenu ? none : undefined}
            />
          ))}
        </KanbanColumn>
      ))}
    </KanbanBoard>
  </div>
)

export const ReactBoardStatic: Story = { render: () => <ReactBoard columns={PAIR_KANBAN_COLUMNS} /> }
export const PortBoardStatic: Story = {
  render: () => <Island component={KanbanPairDemo} props={{ columns: PAIR_KANBAN_COLUMNS }} />,
}
export const ReactBoardFocused: Story = { render: () => <ReactBoard columns={PAIR_KANBAN_COLUMNS} focusedId="c3" /> }
export const PortBoardFocused: Story = {
  render: () => <Island component={KanbanPairDemo} props={{ columns: PAIR_KANBAN_COLUMNS, focusedId: 'c3' }} />,
}
export const ReactBoardMenu: Story = { render: () => <ReactBoard columns={PAIR_KANBAN_COLUMNS} withMenu /> }
export const PortBoardMenu: Story = {
  render: () => <Island component={KanbanPairDemo} props={{ columns: PAIR_KANBAN_COLUMNS, withMenu: true }} />,
}
