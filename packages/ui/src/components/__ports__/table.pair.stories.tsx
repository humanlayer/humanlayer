import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../table'
import { TableDemo } from './table.pair.ui'

const meta = {
  title: 'Ports/Table',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <Table className="w-96">
      <TableCaption>Caption</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>Alpha</TableCell>
          <TableCell>Ready</TableCell>
        </TableRow>
        <TableRow data-state="selected">
          <TableCell>Beta</TableCell>
          <TableCell>Busy</TableCell>
        </TableRow>
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell>2</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  ),
}

export const PortDefault: Story = {
  render: () => <Island component={TableDemo} props={{}} />,
}
