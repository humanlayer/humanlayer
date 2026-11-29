import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { HotkeyHelpModal, Keycap } from '../hotkey-help-modal'
import { HotkeyHelpModalPairDemo, KeycapPairDemo, pairGroups } from './hotkey-help-modal.pair.ui'

const meta = { title: 'Ports/HotkeyHelpModal', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactOpen: Story = {
  render: () => <HotkeyHelpModal open onOpenChange={() => {}} groups={pairGroups} platform="mac" />,
}

export const PortOpen: Story = {
  render: () => <Island component={HotkeyHelpModalPairDemo} props={{}} />,
}

export const ReactSlot: Story = {
  render: () => (
    <HotkeyHelpModal open onOpenChange={() => {}} groups={pairGroups} platform="mac">
      <div className="mb-2 text-xs">Playground slot</div>
    </HotkeyHelpModal>
  ),
}

export const PortSlot: Story = {
  render: () => <Island component={HotkeyHelpModalPairDemo} props={{ withChildren: true }} />,
}

export const ReactKeycap: Story = {
  render: () => (
    <div className="flex items-center gap-2 p-4">
      <Keycap>Esc</Keycap>
      <Keycap size="md">R</Keycap>
      <Keycap className="text-destructive">⌘</Keycap>
    </div>
  ),
}

export const PortKeycap: Story = {
  render: () => <Island component={KeycapPairDemo} props={{}} />,
}
