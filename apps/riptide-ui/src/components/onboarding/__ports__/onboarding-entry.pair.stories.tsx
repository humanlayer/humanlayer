import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { type AgentConnection, useAgentConnectionsStore } from '@/hooks/stores/agentConnectionsStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { PROJECTS_V2_QUERY_KEY } from '@/queries/projects-v2'

import { OnboardingEmptyState } from '../OnboardingEmptyState'
import { SidebarOnboarding } from '../SidebarOnboarding'
import { OnboardingEmptyStateDemo, SidebarOnboardingDemo } from './onboarding-entry.pair.ui'

const meta = {
	title: 'Ports/OnboardingEntry',
	parameters: { layout: 'padded' },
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

interface Variant {
	readonly connections: [AgentConnection, ...AgentConnection[]]
	readonly firstTaskCompletedAt: number | null
	readonly firstStructuredWorkflowCompletedAt: number | null
	readonly withProjects: boolean
}

const NOTHING_DONE: Variant = {
	connections: [CLAUDE_READY, CODEX_READY],
	firstTaskCompletedAt: null,
	firstStructuredWorkflowCompletedAt: null,
	withProjects: false,
}
const TASK_DONE: Variant = { ...NOTHING_DONE, firstTaskCompletedAt: 1 }
const NO_AGENT: Variant = { ...NOTHING_DONE, connections: [CLAUDE_FAILED, CODEX_FAILED] }
const WITH_PROJECTS: Variant = { ...NOTHING_DONE, withProjects: true }

// Seeds the stores and the query cache before either side reads them; the settings scope stays null, so no step waits on the server.
function Seed({ variant, children }: { variant: Variant; children: ReactNode }) {
	const queryClient = useQueryClient()
	useState(() => {
		useAgentConnectionsStore.setState({ agentConnections: variant.connections, dismissedInstallationAdvice: {} })
		useSettingsStore.setState({
			firstTaskCompletedAt: variant.firstTaskCompletedAt,
			firstStructuredWorkflowCompletedAt: variant.firstStructuredWorkflowCompletedAt,
			firstInboundCommentReceivedAt: null,
			projectsV2Enabled: variant.withProjects,
			githubPrPanelEnabled: false,
			onboardingDismissedAt: null,
			_serverSettingsRequestedScope: null,
			_serverSettingsAppliedScope: null,
		})
		if (variant.withProjects) {
			queryClient.setQueryData(PROJECTS_V2_QUERY_KEY, { projects: [] })
		}
	})
	return children
}

// The card's dialog takes a hotkey scope: the Island's tree reads the scopes from the bridge, so the provider's are published over the preview's.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		{children}
	</HotkeysProvider>
)

// Opens the card's dialog by clicking the card, as a user would.
const openDialog = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
	for (let attempt = 0; attempt < 100; attempt++) {
		const button = canvasElement.querySelector<HTMLButtonElement>('button.flex-1')
		if (button) {
			// A user's click focuses the button first; a script's does not.
			button.focus()
			button.click()
			return
		}
		await new Promise((resolve) => setTimeout(resolve, 50))
	}
}

const emptyState = (variant: Variant) => ({
	react: {
		render: () => (
			<Seed variant={variant}>
				<OnboardingEmptyState onCreateTask={noop} onCreateWorkflowTask={noop} />
			</Seed>
		),
	} satisfies Story,
	port: {
		render: () => (
			<Seed variant={variant}>
				<Island component={OnboardingEmptyStateDemo} props={{}} islandKey="onboarding-empty-state-story" />
			</Seed>
		),
	} satisfies Story,
})

const card = (variant: Variant, open = false) => ({
	react: {
		render: () => (
			<Seed variant={variant}>
				<Scoped>
					<SidebarOnboarding onCreateTask={noop} onCreateWorkflowTask={noop} />
				</Scoped>
			</Seed>
		),
		play: open ? openDialog : undefined,
	} satisfies Story,
	port: {
		render: () => (
			<Seed variant={variant}>
				<Scoped>
					<Island component={SidebarOnboardingDemo} props={{}} islandKey="sidebar-onboarding-story" />
				</Scoped>
			</Seed>
		),
		play: open ? openDialog : undefined,
	} satisfies Story,
})

const EMPTY_NOTHING = emptyState(NOTHING_DONE)
const EMPTY_TASK = emptyState(TASK_DONE)
const CARD_NOTHING = card(NOTHING_DONE)
const CARD_TASK = card(TASK_DONE)
const CARD_NO_AGENT = card(NO_AGENT)
const CARD_PROJECTS = card(WITH_PROJECTS)
const CARD_OPEN = card(NOTHING_DONE, true)

export const ReactEmptyStateNothingDone = EMPTY_NOTHING.react
export const PortEmptyStateNothingDone = EMPTY_NOTHING.port
export const ReactEmptyStateTaskDone = EMPTY_TASK.react
export const PortEmptyStateTaskDone = EMPTY_TASK.port
export const ReactCardNothingDone = CARD_NOTHING.react
export const PortCardNothingDone = CARD_NOTHING.port
export const ReactCardTaskDone = CARD_TASK.react
export const PortCardTaskDone = CARD_TASK.port
export const ReactCardNoAgent = CARD_NO_AGENT.react
export const PortCardNoAgent = CARD_NO_AGENT.port
export const ReactCardWithProjects = CARD_PROJECTS.react
export const PortCardWithProjects = CARD_PROJECTS.port
export const ReactCardOpen = CARD_OPEN.react
export const PortCardOpen = CARD_OPEN.port
