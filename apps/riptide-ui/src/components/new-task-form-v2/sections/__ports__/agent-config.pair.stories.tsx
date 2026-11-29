import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'
import { useForm } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'
import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { type AgentType, useSettingsStore } from '@/hooks/stores/settingsStore'
import {
	getDefaultSessionEffort,
	getDefaultSessionFastMode,
	getLaunchConfigurationForCodingAgent,
} from '@/lib/auto-advance'

import { AgentConfigSection } from '../AgentConfigSection'
import { AgentConfigSection as PortAgentConfigSection } from '../AgentConfigSection.ui'

const meta = { title: 'Ports/AgentConfigSection', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = async () => {}

// Every collection the section reads is empty: the registries fall back to the bundled tables and no host is online.
const emptyCollection = () =>
	createCollection<{ id: string }, string>({
		id: `agent-config-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, commit, markReady }) => {
				begin()
				commit()
				markReady()
			},
		},
	})

interface Variant {
	readonly codingAgent: AgentType
	readonly workflow: NewTaskFormV2Input['workflow']
	readonly useFoldCodingAgent: boolean
}

// The form the parent builds from the settings' defaults.
function useStaged({ codingAgent, workflow, useFoldCodingAgent }: Variant) {
	const [staged] = useState(() => {
		useSettingsStore.setState({ useFoldCodingAgent })
		const collection = emptyCollection()
		return {
			sync: { onlineHostsCollection: collection, sessionsCollection: collection },
			internal: { confirmTx: { providerLoginRequests: noop } },
		}
	})
	const settings = useSettingsStore.getState()
	const launch = getLaunchConfigurationForCodingAgent({ codingAgent, ...settings })
	const form = useForm<NewTaskFormV2Input>({
		// SAFETY: the section reads only these fields of the form.
		defaultValues: {
			workflow,
			codingAgent,
			provider: launch.provider,
			model: launch.model,
			effort: getDefaultSessionEffort({ codingAgent, provider: launch.provider, model: launch.model, ...settings }),
			fastMode: getDefaultSessionFastMode({
				codingAgent,
				provider: launch.provider,
				model: launch.model,
				...settings,
			}),
		} as NewTaskFormV2Input,
	})
	useNewTaskFormStore.setState({ form })
	return staged
}

function ReactFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	return (
		// SAFETY: a story: the section reads only the empty collections staged above.
		<SyncContext.Provider value={sync as never}>
			<SyncInternalContext.Provider value={internal as never}>
				<div className="w-[720px]">{children}</div>
			</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ variant, children }: { variant: Variant; children: ReactNode }) {
	const { sync, internal } = useStaged(variant)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the port reads only the empty collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return <div className="w-[720px]">{children}</div>
}

const CLAUDE: Variant = { codingAgent: 'claude', workflow: 'rpi', useFoldCodingAgent: false }
const CODEX: Variant = { codingAgent: 'codelayer', workflow: 'oneshot', useFoldCodingAgent: false }
const FOLD: Variant = { codingAgent: 'fold', workflow: 'prd_tdd', useFoldCodingAgent: true }
const FREEFORM: Variant = { codingAgent: 'claude', workflow: 'freeform', useFoldCodingAgent: false }

const reactSection = <AgentConfigSection hostId="host-1" onFastModeToggle={() => undefined} />
const portSection = <Island component={PortAgentConfigSection} props={{ hostId: 'host-1' }} />

export const ReactClaude: Story = {
	render: () => <ReactFrame variant={CLAUDE}>{reactSection}</ReactFrame>,
}
export const PortClaude: Story = {
	render: () => <PortFrame variant={CLAUDE}>{portSection}</PortFrame>,
}

export const ReactCodex: Story = {
	render: () => <ReactFrame variant={CODEX}>{reactSection}</ReactFrame>,
}
export const PortCodex: Story = {
	render: () => <PortFrame variant={CODEX}>{portSection}</PortFrame>,
}

export const ReactFold: Story = {
	render: () => <ReactFrame variant={FOLD}>{reactSection}</ReactFrame>,
}
export const PortFold: Story = {
	render: () => <PortFrame variant={FOLD}>{portSection}</PortFrame>,
}

export const ReactFreeform: Story = {
	render: () => <ReactFrame variant={FREEFORM}>{reactSection}</ReactFrame>,
}
export const PortFreeform: Story = {
	render: () => <PortFrame variant={FREEFORM}>{portSection}</PortFrame>,
}
