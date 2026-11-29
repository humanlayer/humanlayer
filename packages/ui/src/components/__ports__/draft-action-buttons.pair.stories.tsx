import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { DraftActionButtons } from '../draft-action-buttons'
import { DraftActionButtonsPairDemo } from './draft-action-buttons.pair.ui'

const meta = { title: 'Ports/DraftActionButtons', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

export const ReactDefault: Story = {
  render: () => (
    <div className="p-4">
      <DraftActionButtons
        bypassEnabled={false}
        bypassTimeoutConfiguredMinutes={null}
        onToggleBypass={noop}
        permissionsMode="default"
        onPermissionModeChange={noop}
      />
    </div>
  ),
}
export const PortDefault: Story = {
  render: () => (
    <div className="p-4">
      <Island component={DraftActionButtonsPairDemo} props={{ bypassEnabled: false, permissionsMode: 'default' }} />
    </div>
  ),
}

export const ReactBypassOn: Story = {
  render: () => (
    <div className="p-4">
      <DraftActionButtons
        bypassEnabled
        bypassTimeoutConfiguredMinutes={30}
        onToggleBypass={noop}
        permissionsMode="bypass"
        onPermissionModeChange={noop}
      />
    </div>
  ),
}
export const PortBypassOn: Story = {
  render: () => (
    <div className="p-4">
      <Island component={DraftActionButtonsPairDemo} props={{ bypassEnabled: true, permissionsMode: 'bypass' }} />
    </div>
  ),
}

export const ReactAcceptEdits: Story = {
  render: () => (
    <div className="p-4">
      <DraftActionButtons
        bypassEnabled={false}
        bypassTimeoutConfiguredMinutes={null}
        onToggleBypass={noop}
        permissionsMode="accept_edits"
        onPermissionModeChange={noop}
      />
    </div>
  ),
}
export const PortAcceptEdits: Story = {
  render: () => (
    <div className="p-4">
      <Island component={DraftActionButtonsPairDemo} props={{ bypassEnabled: false, permissionsMode: 'accept_edits' }} />
    </div>
  ),
}

export const ReactCodexDisabled: Story = {
  render: () => (
    <div className="p-4">
      <DraftActionButtons
        bypassEnabled={false}
        bypassTimeoutConfiguredMinutes={null}
        onToggleBypass={noop}
        permissionsMode="default"
        onPermissionModeChange={noop}
        codingAgent="codex"
      />
    </div>
  ),
}
export const PortCodexDisabled: Story = {
  render: () => (
    <div className="p-4">
      <Island
        component={DraftActionButtonsPairDemo}
        props={{ bypassEnabled: false, permissionsMode: 'default', codingAgent: 'codex' }}
      />
    </div>
  ),
}
