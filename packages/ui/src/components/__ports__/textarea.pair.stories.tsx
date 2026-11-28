import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Textarea } from '../textarea'
import { TextareaPairDemo } from './textarea.pair.ui'

const meta = { title: 'Ports/Textarea', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-3 p-4">
      <Textarea placeholder="Placeholder" />
      <Textarea defaultValue="Some text" />
      <Textarea disabled placeholder="Disabled" />
      <Textarea aria-invalid="true" placeholder="Invalid" />
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={TextareaPairDemo} props={{}} /> }
