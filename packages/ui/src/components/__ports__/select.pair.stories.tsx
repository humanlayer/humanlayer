import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '../select'
import { SelectPairDemo } from './select.pair.ui'

const meta: Meta = {
  title: 'Ports/Select',
  parameters: { layout: 'centered' },
}
export default meta
type Story = StoryObj

const Options = () => (
  <>
    <SelectItem value="member">Member</SelectItem>
    <SelectItem value="admin">Admin</SelectItem>
    <SelectItem value="viewer" disabled>
      Viewer
    </SelectItem>
  </>
)

export const ReactDefault: Story = {
  render: () => (
    <div className="w-[220px]">
      <Select defaultValue="member">
        <SelectTrigger className="w-[180px]">
          <SelectValue placeholder="Select a role" />
        </SelectTrigger>
        <SelectContent>
          <Options />
        </SelectContent>
      </Select>
    </div>
  ),
}
export const PortDefault: Story = { render: () => <Island component={SelectPairDemo} props={{ variant: 'default' }} /> }

export const ReactPlaceholder: Story = {
  render: () => (
    <div className="w-[220px]">
      <Select>
        <SelectTrigger className="w-[180px]">
          <SelectValue placeholder="Select a role" />
        </SelectTrigger>
        <SelectContent>
          <Options />
        </SelectContent>
      </Select>
    </div>
  ),
}
export const PortPlaceholder: Story = {
  render: () => <Island component={SelectPairDemo} props={{ variant: 'placeholder' }} />,
}

export const ReactSmall: Story = {
  render: () => (
    <div className="w-[220px]">
      <Select defaultValue="member">
        <SelectTrigger size="sm" className="w-[180px]">
          <SelectValue placeholder="Select a role" />
        </SelectTrigger>
        <SelectContent>
          <Options />
        </SelectContent>
      </Select>
    </div>
  ),
}
export const PortSmall: Story = { render: () => <Island component={SelectPairDemo} props={{ variant: 'small' }} /> }

export const ReactDisabled: Story = {
  render: () => (
    <div className="w-[220px]">
      <Select defaultValue="member" disabled>
        <SelectTrigger className="w-[180px]">
          <SelectValue placeholder="Select a role" />
        </SelectTrigger>
        <SelectContent>
          <Options />
        </SelectContent>
      </Select>
    </div>
  ),
}
export const PortDisabled: Story = { render: () => <Island component={SelectPairDemo} props={{ variant: 'disabled' }} /> }

export const ReactGrouped: Story = {
  render: () => (
    <div className="w-[220px]">
      <Select defaultValue="member">
        <SelectTrigger className="w-[180px]">
          <SelectValue placeholder="Select a role" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Roles</SelectLabel>
            <SelectItem value="member">Member</SelectItem>
            <SelectItem value="admin">Admin</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectItem value="viewer" disabled>
              Viewer
            </SelectItem>
        </SelectContent>
      </Select>
    </div>
  ),
}
export const PortGrouped: Story = { render: () => <Island component={SelectPairDemo} props={{ variant: 'grouped' }} /> }

// A later item selected: opening focuses and highlights it, as Radix does.
export const ReactSecondSelected: Story = {
  render: () => (
    <div className="w-[220px]">
      <Select defaultValue="admin">
        <SelectTrigger className="w-[180px]">
          <SelectValue placeholder="Select a role" />
        </SelectTrigger>
        <SelectContent>
          <Options />
        </SelectContent>
      </Select>
    </div>
  ),
}
export const PortSecondSelected: Story = {
  render: () => <Island component={SelectPairDemo} props={{ variant: 'second' }} />,
}
