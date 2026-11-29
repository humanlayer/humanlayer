import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { AgentGroupEventRow } from '../conversation-stream/agent-group-event-row'
import {
  AgentGroupEventRowPair,
  type AgentGroupEventRowPairVariant,
  agentGroupPairCase,
} from './agent-group-event-row.pair.ui'

const meta = { title: 'Ports/AgentGroupEventRow', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactRow = ({ variant }: { variant: AgentGroupEventRowPairVariant }) => (
  <div className="max-w-2xl border rounded-lg overflow-hidden">
    <AgentGroupEventRow {...agentGroupPairCase(variant)} onToggle={() => undefined} toolResultsByKey={{}} />
  </div>
)

const PortRow = ({ variant }: { variant: AgentGroupEventRowPairVariant }) => (
  <Island component={AgentGroupEventRowPair} props={{ variant }} islandKey={`group-${variant}`} />
)

export const ReactCollapsed: Story = { render: () => <ReactRow variant="collapsed" /> }
export const PortCollapsed: Story = { render: () => <PortRow variant="collapsed" /> }
export const ReactExpanded: Story = { render: () => <ReactRow variant="expanded" /> }
export const PortExpanded: Story = { render: () => <PortRow variant="expanded" /> }
export const ReactRunning: Story = { render: () => <ReactRow variant="running" /> }
export const PortRunning: Story = { render: () => <PortRow variant="running" /> }
export const ReactPending: Story = { render: () => <ReactRow variant="pending" /> }
export const PortPending: Story = { render: () => <PortRow variant="pending" /> }
export const ReactFocused: Story = { render: () => <ReactRow variant="focused" /> }
export const PortFocused: Story = { render: () => <PortRow variant="focused" /> }
export const ReactResponse: Story = { render: () => <ReactRow variant="response" /> }
export const PortResponse: Story = { render: () => <PortRow variant="response" /> }
export const ReactPlain: Story = { render: () => <ReactRow variant="plain" /> }
export const PortPlain: Story = { render: () => <PortRow variant="plain" /> }
