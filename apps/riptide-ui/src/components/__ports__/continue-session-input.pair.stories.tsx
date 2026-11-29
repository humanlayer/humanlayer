import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from '@storybook/test'
import type { ComponentProps } from 'react'

import { ContinueSessionInputPure } from '../ContinueSessionInput'
import { ContinueSessionInputDemo } from './continue-session-input.pair.ui'

const meta = { title: 'Ports/ContinueSessionInput', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

type ReactProps = ComponentProps<typeof ContinueSessionInputPure>

// The data both sides get; the callbacks and flags each side needs for the same behaviour are added below.
type Shared = Partial<
	Pick<
		ReactProps,
		| 'sessionStatus'
		| 'isSubmitting'
		| 'disabled'
		| 'permissionsMode'
		| 'isArchived'
		| 'contextWindowTokens'
		| 'contextWindowLimit'
		| 'model'
		| 'errorMessage'
		| 'isHostOffline'
		| 'hostName'
		| 'canLaunchLocalDaemon'
		| 'isDenying'
		| 'isForkMode'
		| 'showFork'
		| 'forkedFromMessage'
		| 'showSessionCosts'
		| 'totalCostUsd'
		| 'pendingUploadCount'
		| 'taskId'
		| 'taskSlug'
	>
>

const Frame = ({ children }: { children: React.ReactNode }) => (
	<div className="w-full max-w-3xl p-4 bg-background">{children}</div>
)

function ReactComposer({ queue, ...shared }: Shared & { queue?: boolean }) {
	return (
		<Frame>
			<ContinueSessionInputPure
				sessionId="pair-session"
				canPrompt
				canManageSession
				multiplayerPromptingControl={<></>}
				onSubmit={fn()}
				onFocusChange={fn()}
				onToggleBypass={fn()}
				onPermissionModeChange={fn()}
				onToggleArchive={fn()}
				onModelSelectorOpenChange={fn()}
				updateSessionModel={fn()}
				updateSessionEffort={fn()}
				updateSessionFastMode={fn()}
				onInterrupt={queue ? fn() : undefined}
				onQueue={queue ? fn() : undefined}
				onLaunchDaemon={shared.canLaunchLocalDaemon ? fn() : undefined}
				onCancelDeny={fn()}
				onSubmitDeny={fn()}
				onForkConfirm={fn()}
				onForkCancel={fn()}
				{...shared}
			/>
		</Frame>
	)
}

function PortComposer({ queue, ...shared }: Shared & { queue?: boolean }) {
	return (
		<Frame>
			<Island
				component={ContinueSessionInputDemo}
				islandKey="continue-session-input-pair"
				props={{
					sessionId: 'pair-session',
					canPrompt: true,
					canManageSession: true,
					canQueue: queue === true,
					canInterrupt: queue === true,
					hasLaunchDaemon: shared.canLaunchLocalDaemon === true,
					...shared,
				}}
			/>
		</Frame>
	)
}

const defaultState: Shared & { queue?: boolean } = {
		sessionStatus: 'ready_for_input',
		permissionsMode: 'default',
		contextWindowTokens: 42000,
		contextWindowLimit: 968000,
		model: 'claude-sonnet-5',
	}

const runningState: Shared & { queue?: boolean } = {
		sessionStatus: 'running',
		permissionsMode: 'default',
		contextWindowTokens: 84000,
		contextWindowLimit: 968000,
		model: 'claude-sonnet-5',
		queue: true,
	}

const failedState: Shared & { queue?: boolean } = {
		sessionStatus: 'failed',
		permissionsMode: 'default',
		contextWindowTokens: 50000,
		contextWindowLimit: 968000,
		model: 'claude-sonnet-5',
		errorMessage: 'PROCESS EXITED WITH CODE 1',
	}

const denyingState: Shared & { queue?: boolean } = {
		sessionStatus: 'needs_approval',
		permissionsMode: 'default',
		model: 'claude-sonnet-5',
		isDenying: true,
	}

const forkState: Shared & { queue?: boolean } = {
		sessionStatus: 'ready_for_input',
		permissionsMode: 'default',
		model: 'claude-sonnet-5',
		isForkMode: true,
		forkedFromMessage: 'Please refactor the parser',
	}

const hostOfflineState: Shared & { queue?: boolean } = {
		sessionStatus: 'ready_for_input',
		permissionsMode: 'default',
		model: 'claude-sonnet-5',
		isHostOffline: true,
		hostName: 'workstation',
		canLaunchLocalDaemon: true,
	}

const archivedState: Shared & { queue?: boolean } = {
		sessionStatus: 'ready_for_input',
		permissionsMode: 'bypass',
		isArchived: true,
		model: 'claude-sonnet-5',
		showSessionCosts: true,
		totalCostUsd: 1.234,
		pendingUploadCount: 2,
		taskId: 'task-1',
		taskSlug: 'task-slug',
	}

const storyOf = (render: Story['render']): Story => ({ render })

export const ReactDefault = storyOf(() => <ReactComposer {...defaultState} />)
export const PortDefault = storyOf(() => <PortComposer {...defaultState} />)
export const ReactRunning = storyOf(() => <ReactComposer {...runningState} />)
export const PortRunning = storyOf(() => <PortComposer {...runningState} />)
export const ReactFailed = storyOf(() => <ReactComposer {...failedState} />)
export const PortFailed = storyOf(() => <PortComposer {...failedState} />)
export const ReactDenying = storyOf(() => <ReactComposer {...denyingState} />)
export const PortDenying = storyOf(() => <PortComposer {...denyingState} />)
export const ReactFork = storyOf(() => <ReactComposer {...forkState} />)
export const PortFork = storyOf(() => <PortComposer {...forkState} />)
export const ReactHostOffline = storyOf(() => <ReactComposer {...hostOfflineState} />)
export const PortHostOffline = storyOf(() => <PortComposer {...hostOfflineState} />)
export const ReactArchived = storyOf(() => <ReactComposer {...archivedState} />)
export const PortArchived = storyOf(() => <PortComposer {...archivedState} />)
