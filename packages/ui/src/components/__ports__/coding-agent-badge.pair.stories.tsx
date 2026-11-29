import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { CodingAgentBadge } from '../coding-agent-badge'
import { CodingAgentBadgePairDemo } from './coding-agent-badge.pair.ui'

const meta = { title: 'Ports/CodingAgentBadge', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactDemo = () => (
  <div className="flex flex-wrap items-center gap-2 p-4">
    <CodingAgentBadge codingAgent="claude" />
    <CodingAgentBadge codingAgent="codelayer" provider="codex" />
    <CodingAgentBadge codingAgent="codelayer" provider="anthropic" />
    <CodingAgentBadge codingAgent="codelayer" />
    <CodingAgentBadge codingAgent="opencode" variant="secondary" />
    <CodingAgentBadge codingAgent="pi" variant="outline" className="text-xs" />
    <CodingAgentBadge codingAgent={null} />
    <CodingAgentBadge codingAgent="mystery-agent" variant="destructive" />
  </div>
)

export const ReactAll: Story = { render: () => <ReactDemo /> }
export const PortAll: Story = { render: () => <Island component={CodingAgentBadgePairDemo} props={{}} /> }
