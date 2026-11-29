import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { SessionActionButtons } from '../session-action-buttons'
import { SessionActionButtonsDemo } from './session-action-buttons.pair.ui'

const meta = { title: 'Ports/SessionActionButtons', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const base = {
  bypassEnabled: false,
  bypassTimeoutMinutes: null,
  onToggleBypass: noop,
  permissionsMode: 'default' as const,
  onPermissionModeChange: noop,
  isArchived: false,
  sessionStatus: 'ready_for_input',
  onToggleArchive: noop,
}

export const ReactDefault: Story = {
  render: () => (
    <div className="p-4">
      <SessionActionButtons {...base} />
    </div>
  ),
}

export const PortDefault: Story = {
  render: () => (
    <div className="p-4">
      <Island component={SessionActionButtonsDemo} props={{ permissionsMode: 'default' }} />
    </div>
  ),
}

export const ReactAcceptEdits: Story = {
  render: () => (
    <div className="p-4">
      <SessionActionButtons {...base} permissionsMode="accept_edits" />
    </div>
  ),
}

export const PortAcceptEdits: Story = {
  render: () => (
    <div className="p-4">
      <Island component={SessionActionButtonsDemo} props={{ permissionsMode: 'accept_edits' }} />
    </div>
  ),
}

export const ReactAuto: Story = {
  render: () => (
    <div className="p-4">
      <SessionActionButtons {...base} permissionsMode="auto" />
    </div>
  ),
}

export const PortAuto: Story = {
  render: () => (
    <div className="p-4">
      <Island component={SessionActionButtonsDemo} props={{ permissionsMode: 'auto' }} />
    </div>
  ),
}

export const ReactNonClaude: Story = {
  render: () => (
    <div className="p-4">
      <SessionActionButtons {...base} codingAgent="codelayer" />
    </div>
  ),
}

export const PortNonClaude: Story = {
  render: () => (
    <div className="p-4">
      <Island component={SessionActionButtonsDemo} props={{ permissionsMode: 'default', codingAgent: 'codelayer' }} />
    </div>
  ),
}

export const ReactAllControls: Story = {
  render: () => (
    <div className="p-4">
      <SessionActionButtons
        {...base}
        bypassEnabled
        showAutoAdvance
        autoAdvanceEnabled
        autoAdvanceNextStepName="plan"
        onToggleAutoAdvance={noop}
        showFork
        onFork={noop}
        sessionStatus="running"
        archiveShortcutKeys={['e']}
      />
    </div>
  ),
}

export const PortAllControls: Story = {
  render: () => (
    <div className="p-4">
      <Island
        component={SessionActionButtonsDemo}
        props={{
          permissionsMode: 'default',
          bypassEnabled: true,
          showAutoAdvance: true,
          autoAdvanceEnabled: true,
          showFork: true,
          sessionStatus: 'running',
        }}
      />
    </div>
  ),
}

export const ReactArchivedForkDisabled: Story = {
  render: () => (
    <div className="p-4">
      <SessionActionButtons
        {...base}
        isArchived
        showAutoAdvance
        onToggleAutoAdvance={noop}
        showFork
        onFork={noop}
        forkDisabled
      />
    </div>
  ),
}

export const PortArchivedForkDisabled: Story = {
  render: () => (
    <div className="p-4">
      <Island
        component={SessionActionButtonsDemo}
        props={{ permissionsMode: 'default', isArchived: true, showAutoAdvance: true, showFork: true, forkDisabled: true }}
      />
    </div>
  ),
}

export const ReactControlsDisabled: Story = {
  render: () => (
    <div className="p-4">
      <SessionActionButtons {...base} permissionsMode="auto" promptControlsDisabled bypassEnabled />
    </div>
  ),
}

export const PortControlsDisabled: Story = {
  render: () => (
    <div className="p-4">
      <Island
        component={SessionActionButtonsDemo}
        props={{ permissionsMode: 'auto', promptControlsDisabled: true, bypassEnabled: true }}
      />
    </div>
  ),
}

export const ReactNoOwnerControls: Story = {
  render: () => (
    <div className="p-4">
      <SessionActionButtons {...base} showAutoAdvance onToggleAutoAdvance={noop} showFork onFork={noop} showOwnerControls={false} />
    </div>
  ),
}

export const PortNoOwnerControls: Story = {
  render: () => (
    <div className="p-4">
      <Island
        component={SessionActionButtonsDemo}
        props={{ permissionsMode: 'default', showAutoAdvance: true, showFork: true, showOwnerControls: false }}
      />
    </div>
  ),
}
