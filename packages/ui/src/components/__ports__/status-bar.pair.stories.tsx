import { CLAUDE_EFFORT_LEVELS_BY_MODEL } from '@humanlayer/ai/config'
import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { StatusBar } from '../status-bar'
import { StatusBar as StatusBarUi } from '../status-bar.ui'

const meta = {
  title: 'Ports/StatusBar',
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-[500px] border rounded-lg overflow-hidden">
        <Story />
      </div>
    ),
  ],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const opus47Levels = CLAUDE_EFFORT_LEVELS_BY_MODEL['claude-opus-4-7'] ?? []

export const ReactDraft: Story = {
  render: () => <StatusBar status="draft" model="sonnet" onModelChange={noop} />,
}

export const PortDraft: Story = {
  render: () => <Island component={StatusBarUi} props={{ status: 'draft', model: 'sonnet' }} />,
}

export const ReactRunning: Story = {
  render: () => <StatusBar status="running" model="claude-sonnet-5" onModelChange={noop} />,
}

export const PortRunning: Story = {
  render: () => <Island component={StatusBarUi} props={{ status: 'running', model: 'claude-sonnet-5' }} />,
}

export const ReactReady: Story = {
  render: () => <StatusBar status="ready_for_input" model="opus" onModelChange={noop} />,
}

export const PortReady: Story = {
  render: () => <Island component={StatusBarUi} props={{ status: 'ready_for_input', model: 'opus' }} />,
}

export const ReactFailed: Story = {
  render: () => <StatusBar status="failed" model="opus" onModelChange={noop} />,
}

export const PortFailed: Story = {
  render: () => <Island component={StatusBarUi} props={{ status: 'failed', model: 'opus' }} />,
}

export const ReactInterrupted: Story = {
  render: () => <StatusBar status="interrupted" model="opus" onModelChange={noop} />,
}

export const PortInterrupted: Story = {
  render: () => <Island component={StatusBarUi} props={{ status: 'interrupted', model: 'opus' }} />,
}

export const ReactCustomStatus: Story = {
  render: () => (
    <StatusBar status="draft" statusText="Ready to launch" statusClassName="text-primary" model="opus" onModelChange={noop} />
  ),
}

export const PortCustomStatus: Story = {
  render: () => (
    <Island
      component={StatusBarUi}
      props={{ status: 'draft', statusText: 'Ready to launch', statusClassName: 'text-primary', model: 'opus' }}
    />
  ),
}

export const ReactDisabled: Story = {
  render: () => <StatusBar status="running" model="claude-sonnet-5" onModelChange={noop} disabled />,
}

export const PortDisabled: Story = {
  render: () => <Island component={StatusBarUi} props={{ status: 'running', model: 'claude-sonnet-5', disabled: true }} />,
}

export const ReactAgentSelector: Story = {
  render: () => (
    <StatusBar status="draft" model="claude-sonnet-5" onModelChange={noop} agent="claude" provider="anthropic" onAgentChange={noop} />
  ),
}

export const PortAgentSelector: Story = {
  render: () => (
    <Island
      component={StatusBarUi}
      props={{ status: 'draft', model: 'claude-sonnet-5', agent: 'claude', provider: 'anthropic', agentChangeable: true }}
    />
  ),
}

export const ReactEffortAndFastMode: Story = {
  render: () => (
    <StatusBar
      status="draft"
      model="claude-opus-4-7"
      onModelChange={noop}
      agent="claude"
      effort="xhigh"
      onEffortChange={noop}
      effortCapability={{ supported: true, levels: opus47Levels }}
      fastMode
      onFastModeChange={noop}
      fastModeCapability={{ supported: true }}
    />
  ),
}

export const PortEffortAndFastMode: Story = {
  render: () => (
    <Island
      component={StatusBarUi}
      props={{
        status: 'draft',
        model: 'claude-opus-4-7',
        agent: 'claude',
        effort: 'xhigh',
        effortCapability: { supported: true, levels: opus47Levels },
        effortChangeable: true,
        fastMode: true,
        fastModeCapability: { supported: true },
        fastModeChangeable: true,
      }}
    />
  ),
}

export const ReactModelMenuOpen: Story = {
  render: () => <StatusBar status="draft" model="claude-sonnet-5" onModelChange={noop} modelSelectorOpen onModelSelectorOpenChange={noop} />,
}

export const PortModelMenuOpen: Story = {
  render: () => <Island component={StatusBarUi} props={{ status: 'draft', model: 'claude-sonnet-5', modelSelectorOpen: true }} />,
}
