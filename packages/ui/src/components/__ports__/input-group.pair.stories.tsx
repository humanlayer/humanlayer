import type { Meta, StoryObj } from '@storybook/react'
import { Search } from 'lucide-react'

import { Island } from '../../effect-ui/Island'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from '../input-group'
import { InputGroupPairDemo } from './input-group.pair.ui'

const meta = { title: 'Ports/InputGroup', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex w-[360px] flex-col gap-4 p-4">
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput placeholder="Search" />
        <InputGroupAddon align="inline-end">
          <InputGroupButton>Go</InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupInput placeholder="Domain" />
        <InputGroupAddon align="inline-end">
          <InputGroupText>.com</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupTextarea placeholder="Message" />
        <InputGroupAddon align="block-end">
          <InputGroupButton size="sm" variant="outline">
            Send
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupAddon align="block-start">
          <InputGroupText>Title</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput aria-invalid="true" />
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs">x</InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={InputGroupPairDemo} props={{}} /> }
