import type { Meta, StoryObj } from '@storybook/react-vite'
import { type ReactNode, useState } from 'react'

import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'

import { AgentSetupStep } from '../AgentSetupStep'
import { ReactAgentSetupStep } from './ReactAgentSetupStep.reference'

const meta = {
	title: 'Ports/AgentSetupStep',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[560px] max-w-full border-y p-0 text-sm">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const READY_NATIVE: AgentConnection = {
	status: 'ready',
	agent: 'claude',
	path: '/Users/dev/.local/bin/claude',
	version: '2.1.240',
	installationSource: 'native',
	checkedAt: 0,
}
const READY_NPM: AgentConnection = { ...READY_NATIVE, installationSource: 'npm' }
const CODEX_READY: AgentConnection = {
	status: 'ready',
	agent: 'codex',
	path: '/usr/local/bin/humanlayer',
	version: '0.200.0',
	installationSource: 'native',
	checkedAt: 0,
}
const CLAUDE_FAILED: AgentConnection = {
	status: 'failed',
	agent: 'claude',
	path: null,
	version: null,
	installationSource: null,
	failure: { reason: 'not_found', details: 'claude: command not found' },
	checkedAt: 0,
}
const CODEX_FAILED: AgentConnection = {
	status: 'failed',
	agent: 'codex',
	path: null,
	version: null,
	installationSource: null,
	failure: { reason: 'not_found', details: 'humanlayer: command not found' },
	checkedAt: 0,
}

interface Variant {
	readonly open: boolean
	readonly connections: [AgentConnection, ...AgentConnection[]]
}

// No agent is `not_checked`, so neither side starts a probe.
function Staged({ variant, children }: { variant: Variant; children: ReactNode }) {
	useState(() => {
		useAgentConnectionsStore.setState({ agentConnections: variant.connections, dismissedInstallationAdvice: {} })
		return null
	})
	return children
}

const react = (variant: Variant): Story => ({
	render: () => (
		<Staged variant={variant}>
			<ReactAgentSetupStep open={variant.open} onToggle={noop} onAgentReady={noop} />
		</Staged>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<Staged variant={variant}>
			<AgentSetupStep open={variant.open} onToggle={noop} onAgentReady={noop} />
		</Staged>
	),
})

const OPEN_FAILED: Variant = { open: true, connections: [CLAUDE_FAILED, CODEX_FAILED] }
const OPEN_ONE_READY: Variant = { open: true, connections: [READY_NATIVE, CODEX_FAILED] }
const OPEN_BOTH_READY: Variant = { open: true, connections: [READY_NATIVE, CODEX_READY] }
const OPEN_ADVICE: Variant = { open: true, connections: [READY_NPM, CODEX_FAILED] }
const CLOSED_FAILED: Variant = { open: false, connections: [CLAUDE_FAILED, CODEX_FAILED] }
const CLOSED_READY: Variant = { open: false, connections: [READY_NATIVE, CODEX_READY] }

export const ReactOpenFailed = react(OPEN_FAILED)
export const PortOpenFailed = port(OPEN_FAILED)
export const ReactOpenOneReady = react(OPEN_ONE_READY)
export const PortOpenOneReady = port(OPEN_ONE_READY)
export const ReactOpenBothReady = react(OPEN_BOTH_READY)
export const PortOpenBothReady = port(OPEN_BOTH_READY)
export const ReactOpenAdvice = react(OPEN_ADVICE)
export const PortOpenAdvice = port(OPEN_ADVICE)
export const ReactClosedFailed = react(CLOSED_FAILED)
export const PortClosedFailed = port(CLOSED_FAILED)
export const ReactClosedReady = react(CLOSED_READY)
export const PortClosedReady = port(CLOSED_READY)

