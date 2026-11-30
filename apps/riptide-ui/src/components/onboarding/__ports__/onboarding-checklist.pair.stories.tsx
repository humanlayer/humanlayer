import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'

import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { PROJECTS_V2_QUERY_KEY } from '@/queries/projects-v2'

import { OnboardingChecklist } from '../OnboardingChecklist'
import { OnboardingChecklistDemo } from './onboarding-checklist.pair.ui'

const meta = {
	title: 'Ports/OnboardingChecklist',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[560px] max-w-full p-4 text-sm">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const CHECKED_AT = 0

const CLAUDE_READY: AgentConnection = {
	status: 'ready',
	agent: 'claude',
	path: '/Users/dev/.local/bin/claude',
	version: '2.1.240',
	installationSource: 'native',
	checkedAt: CHECKED_AT,
}
const CODEX_READY: AgentConnection = { ...CLAUDE_READY, agent: 'codex', path: '/usr/local/bin/humanlayer' }
const CLAUDE_FAILED: AgentConnection = {
	status: 'failed',
	agent: 'claude',
	path: null,
	version: null,
	installationSource: null,
	failure: { reason: 'not_found', details: 'claude: command not found' },
	checkedAt: CHECKED_AT,
}
const CODEX_FAILED: AgentConnection = { ...CLAUDE_FAILED, agent: 'codex' }

const PROJECTS = [
	{ id: '5f7a0d0e-0000-4000-8000-000000000001', name: 'HumanLayer', description: 'The monorepo', repositories: [] },
	{ id: '5f7a0d0e-0000-4000-8000-000000000002', name: 'Docs', description: null, repositories: [] },
] as unknown as ProjectV2[]

interface Variant {
	readonly connections: [AgentConnection, ...AgentConnection[]]
	readonly firstTaskCompletedAt: number | null
	readonly firstStructuredWorkflowCompletedAt: number | null
	readonly projects: readonly ProjectV2[] | null
	readonly deviceSetupOnly?: boolean
	readonly customAction?: boolean
}

const READY = [CLAUDE_READY, CODEX_READY] as [AgentConnection, ...AgentConnection[]]
const NOTHING_DONE: Variant = {
	connections: READY,
	firstTaskCompletedAt: null,
	firstStructuredWorkflowCompletedAt: null,
	projects: null,
}
const TASK_DONE: Variant = { ...NOTHING_DONE, firstTaskCompletedAt: 1 }
const ALL_DONE: Variant = { ...TASK_DONE, firstStructuredWorkflowCompletedAt: 1 }
const NO_AGENT: Variant = { ...NOTHING_DONE, connections: [CLAUDE_FAILED, CODEX_FAILED] }
const DEVICE_SETUP: Variant = { ...NOTHING_DONE, deviceSetupOnly: true }
const CUSTOM_ACTION: Variant = { ...NOTHING_DONE, customAction: true }
const WITH_PROJECTS: Variant = { ...NOTHING_DONE, projects: PROJECTS }
const EMPTY_PROJECTS: Variant = { ...NOTHING_DONE, projects: [] }

// Seeds the stores and the query cache before either side reads them; the settings scope stays null, so no step waits on the server.
function Seed({ variant, children }: { variant: Variant; children: ReactNode }) {
	const queryClient = useQueryClient()
	useState(() => {
		useAgentConnectionsStore.setState({ agentConnections: variant.connections, dismissedInstallationAdvice: {} })
		useSettingsStore.setState({
			firstTaskCompletedAt: variant.firstTaskCompletedAt,
			firstStructuredWorkflowCompletedAt: variant.firstStructuredWorkflowCompletedAt,
			firstInboundCommentReceivedAt: null,
			projectsV2Enabled: variant.projects !== null,
			githubPrPanelEnabled: false,
			_serverSettingsRequestedScope: null,
			_serverSettingsAppliedScope: null,
		})
		if (variant.projects !== null) {
			queryClient.setQueryData(PROJECTS_V2_QUERY_KEY, { projects: variant.projects })
		}
	})
	return children
}

const react = (variant: Variant): Story => ({
	render: () => (
		<Seed variant={variant}>
			<OnboardingChecklist
				onCreateTask={noop}
				deviceSetupOnly={variant.deviceSetupOnly}
				createTaskAction={variant.customAction ? <button type="button">Custom create action</button> : undefined}
			/>
		</Seed>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<Seed variant={variant}>
			<Island
				component={OnboardingChecklistDemo}
				props={{ deviceSetupOnly: variant.deviceSetupOnly ?? false, customAction: variant.customAction ?? false }}
				islandKey="onboarding-checklist-story"
			/>
		</Seed>
	),
})

export const ReactNothingDone = react(NOTHING_DONE)
export const PortNothingDone = port(NOTHING_DONE)
export const ReactTaskDone = react(TASK_DONE)
export const PortTaskDone = port(TASK_DONE)
export const ReactAllDone = react(ALL_DONE)
export const PortAllDone = port(ALL_DONE)
export const ReactNoAgent = react(NO_AGENT)
export const PortNoAgent = port(NO_AGENT)
export const ReactDeviceSetup = react(DEVICE_SETUP)
export const PortDeviceSetup = port(DEVICE_SETUP)
export const ReactCustomAction = react(CUSTOM_ACTION)
export const PortCustomAction = port(CUSTOM_ACTION)
export const ReactWithProjects = react(WITH_PROJECTS)
export const PortWithProjects = port(WITH_PROJECTS)
export const ReactEmptyProjects = react(EMPTY_PROJECTS)
export const PortEmptyProjects = port(EMPTY_PROJECTS)
