import type { Meta, StoryObj } from '@storybook/react-vite'

import type { AgentConnection } from '@/hooks/stores/agentConnectionsStore'
import type { CodingAgent } from '@/integrations/desktop/diagnostics'

import { AgentPanel } from '../agent-setup/AgentPanel'
import { ReactAgentPanel } from './ReactAgentPanel.reference'

const meta = {
	title: 'Ports/AgentPanel',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="grid w-[520px] max-w-full gap-3 p-4 text-sm">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const READY: AgentConnection = {
	status: 'ready',
	agent: 'claude',
	path: '/Users/dev/.local/bin/claude',
	version: '2.1.240',
	installationSource: 'native',
	checkedAt: 0,
}
const OLD_VERSION: AgentConnection = { ...READY, version: '2.0.1', installationSource: 'npm' }
const NOT_FOUND: AgentConnection = {
	status: 'failed',
	agent: 'claude',
	path: null,
	version: null,
	installationSource: null,
	failure: { reason: 'not_found', details: 'claude: command not found\nPATH=/usr/bin' },
	checkedAt: 0,
}
const UNSUPPORTED: AgentConnection = {
	status: 'failed',
	agent: 'claude',
	path: '/usr/local/bin/claude',
	version: '1.0.0',
	installationSource: 'npm',
	failure: { reason: 'unsupported_version', details: '' },
	checkedAt: 0,
}

interface Variant {
	readonly agent: CodingAgent
	readonly connection: AgentConnection | undefined
	readonly isChecking: boolean
	readonly probeError: string | null
	readonly showInstallationAdvice: boolean
}

const base: Variant = {
	agent: 'claude',
	connection: undefined,
	isChecking: false,
	probeError: null,
	showInstallationAdvice: false,
}

const reactStory = (variant: Variant): Story => ({
	render: () => (
		<ReactAgentPanel
			{...variant}
			localHostId={null}
			onCheck={noop}
			onDismissInstallationAdvice={noop}
		/>
	),
})
const portStory = (variant: Variant): Story => ({
	render: () => (
		<AgentPanel {...variant} localHostId={null} onCheck={noop} onDismissInstallationAdvice={noop} />
	),
})

const unconfigured = base
const checking: Variant = { ...base, isChecking: true }
const probeError: Variant = { ...base, probeError: 'The desktop host did not answer' }
const ready: Variant = { ...base, connection: READY }
const readyOld: Variant = { ...base, connection: OLD_VERSION }
const readyAdvice: Variant = { ...base, connection: OLD_VERSION, showInstallationAdvice: true, probeError: 'timed out' }
const readyChecking: Variant = { ...base, connection: READY, isChecking: true }
const notFound: Variant = { ...base, connection: NOT_FOUND }
const unsupported: Variant = { ...base, connection: UNSUPPORTED }
const codex: Variant = { ...base, agent: 'codex' }

export const ReactUnconfigured = reactStory(unconfigured)
export const PortUnconfigured = portStory(unconfigured)
export const ReactChecking = reactStory(checking)
export const PortChecking = portStory(checking)
export const ReactProbeError = reactStory(probeError)
export const PortProbeError = portStory(probeError)
export const ReactReady = reactStory(ready)
export const PortReady = portStory(ready)
export const ReactReadyOldVersion = reactStory(readyOld)
export const PortReadyOldVersion = portStory(readyOld)
export const ReactReadyAdvice = reactStory(readyAdvice)
export const PortReadyAdvice = portStory(readyAdvice)
export const ReactReadyChecking = reactStory(readyChecking)
export const PortReadyChecking = portStory(readyChecking)
export const ReactNotFound = reactStory(notFound)
export const PortNotFound = portStory(notFound)
export const ReactUnsupported = reactStory(unsupported)
export const PortUnsupported = portStory(unsupported)
export const ReactCodex = reactStory(codex)
export const PortCodex = portStory(codex)
