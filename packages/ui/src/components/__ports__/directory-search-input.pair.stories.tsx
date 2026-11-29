import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'
import { userEvent, within } from 'storybook/test'

import { Island } from '../../effect-ui/Island'
import { DirectorySearchInput } from '../directory-search-input'
import { DirectorySearchInputPairDemo } from './directory-search-input.pair.ui'

const meta = { title: 'Ports/DirectorySearchInput', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const recent = [
  '/Users/dev/code/humanlayer/humanlayer',
  '/Users/dev/code/humanlayer/other-project',
  '/Users/dev/code/sandbox/hello-world',
  '/Users/dev/notes',
]

interface DemoProps {
  initialValue?: string
  recentDirectories?: string[]
  disabled?: boolean
}

const ReactDemo = ({ initialValue = '', recentDirectories, disabled }: DemoProps) => {
  const [value, setValue] = useState(initialValue)
  return (
    <div className="h-[320px] w-[420px] p-4">
      <DirectorySearchInput
        value={value}
        onChange={setValue}
        recentDirectories={recentDirectories}
        disabled={disabled}
        className="mt-1"
      />
    </div>
  )
}

const PortDemo = ({ initialValue, recentDirectories, disabled }: DemoProps) => (
  <div className="h-[320px] w-[420px] p-4">
    <Island
      component={DirectorySearchInputPairDemo}
      props={{ initialValue, recentDirectories, disabled, class: 'mt-1' }}
    />
  </div>
)

// The port draws a tick after the story mounts: let it settle before the first press.
const settle = () => new Promise((resolve) => setTimeout(resolve, 500))

const focusInput = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const canvas = within(canvasElement)
  const input = await canvas.findByRole('textbox')
  await settle()
  await userEvent.click(input)
}

const typeQuery = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const canvas = within(canvasElement)
  const input = await canvas.findByRole('textbox')
  await userEvent.click(input)
  // The popup takes focus as it opens and hands it back a moment later.
  await settle()
  await userEvent.type(input, 'hum', { skipClick: true })
}

export const ReactEmpty: Story = { render: () => <ReactDemo /> }
export const PortEmpty: Story = { render: () => <PortDemo /> }

export const ReactFilled: Story = { render: () => <ReactDemo initialValue="/Users/dev/code" /> }
export const PortFilled: Story = { render: () => <PortDemo initialValue="/Users/dev/code" /> }

export const ReactDisabled: Story = { render: () => <ReactDemo initialValue="/Users/dev/code" disabled /> }
export const PortDisabled: Story = { render: () => <PortDemo initialValue="/Users/dev/code" disabled /> }

export const ReactRecentOpen: Story = {
  render: () => <ReactDemo recentDirectories={recent} />,
  play: focusInput,
}
export const PortRecentOpen: Story = {
  render: () => <PortDemo recentDirectories={recent} />,
  play: focusInput,
}

export const ReactTyped: Story = {
  render: () => <ReactDemo recentDirectories={recent} />,
  play: typeQuery,
}
export const PortTyped: Story = {
  render: () => <PortDemo recentDirectories={recent} />,
  play: typeQuery,
}
