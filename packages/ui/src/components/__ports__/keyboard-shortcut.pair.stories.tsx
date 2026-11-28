import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { KeyboardShortcut } from '../keyboard-shortcut'
import { KeyboardShortcutDemo } from './keyboard-shortcut.pair.ui'

const meta = {
  title: 'Ports/KeyboardShortcut',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <KeyboardShortcut size="xs">⌘+K</KeyboardShortcut>
      <KeyboardShortcut>⌘+K</KeyboardShortcut>
      <KeyboardShortcut size="md">⌘+K</KeyboardShortcut>
    </div>
  ),
}

export const PortDefault: Story = {
  render: () => <Island component={KeyboardShortcutDemo} props={{}} />,
}
