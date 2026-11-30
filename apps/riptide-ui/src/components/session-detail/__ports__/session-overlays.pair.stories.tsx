import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { createInitialLaunchDaemonState } from '@/hooks/use-launch-daemon'

import { SessionDetailContext } from '../session-detail-context'
import { SessionOverlays } from '../SessionOverlays'
import { SessionOverlays as SessionOverlaysPort } from '../SessionOverlays.ui'

const meta = { title: 'Ports/SessionOverlays', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The overlays read the hotkey scopes of the nearest provider: the Island's tree reads them from the bridge.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: React.ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		{children}
	</HotkeysProvider>
)

const base = { sessionId: 's1', createdAt: new Date(0) } as const

const toolCall: ConversationEvent = {
	...base,
	id: 'call',
	eventType: 'tool_call',
	toolName: 'Bash',
	toolInputJson: JSON.stringify({ command: 'bun test', description: 'Run the tests' }),
	isCompleted: true,
}

const toolResult: ConversationEvent = {
	...base,
	id: 'result',
	eventType: 'tool_result',
	toolResultContent: '2 failed\nexit code: 1',
}

interface Overlay {
	readonly bypassDialogOpen?: boolean
	readonly bypassNudgeOpen?: boolean
	readonly iterateDialogOpen?: boolean
	readonly interrupt?: boolean
	readonly launchModalOpen?: boolean
	readonly toolModal?: boolean
}

const SUB_AGENTS = [
	{ id: 'a1', displayName: 'Explore', description: 'Find the call sites', toolCallCount: 4 },
	{ id: 'a2', displayName: 'Plan', description: '', toolCallCount: 1 },
]

// Only what the overlays read; the rest of the session detail does not matter to them.
const detailOf = (overlay: Overlay) => ({
	session: { id: 's1', working_directory: '/repo' },
	conversation: { runningSubAgents: SUB_AGENTS },
	modalEvent: overlay.toolModal ? toolCall : null,
	modalResult: overlay.toolModal ? toolResult : null,
	closeToolModal: noop,
	handleOpenFile: noop,
	pendingInterruptIntent: overlay.interrupt ? 'send' : null,
	closeInterruptDialog: noop,
	sendControls: { handleInterruptConfirm: noop, handleInterruptCancel: noop },
	permissionControls: {
		bypassDialogOpen: overlay.bypassDialogOpen ?? false,
		setBypassDialogOpen: noop,
		handleBypassConfirm: noop,
		bypassNudgeOpen: overlay.bypassNudgeOpen ?? false,
		dismissBypassNudge: noop,
		setBypassNudgeSilenced: noop,
	},
	autoAdvance: {
		iterateDialogOpen: overlay.iterateDialogOpen ?? false,
		setIterateDialogOpen: noop,
		handleIterateConfirm: noop,
		iterateDialogSilenced: false,
		setIterateDialogSilenced: noop,
	},
	host: {
		launchModalOpen: overlay.launchModalOpen ?? false,
		setLaunchModalOpen: noop,
		launchDaemon: {
			state: createInitialLaunchDaemonState(),
			launch: noop,
			reset: noop,
			canLaunch: true,
			isRunning: false,
		},
	},
	selectedArtifactViewerMode: { kind: 'standard' },
	fork: { showForkSelector: false },
	artifactPanel: {
		selectedArtifact: null,
		selectedArtifactId: null,
		selectedArtifactImageUrl: null,
		isArtifactFullscreen: false,
		isFullscreenModalOpen: false,
	},
})

const withReact = (overlay: Overlay): Story => ({
	render: () => (
		<Scoped>
			{/* SAFETY: a story: the overlays read only the fields built above. */}
			<SessionDetailContext.Provider value={detailOf(overlay) as never}>
				<SessionOverlays />
			</SessionDetailContext.Provider>
		</Scoped>
	),
})

const withPort = (overlay: Overlay): Story => ({
	render: () => (
		<Scoped>
			{/* SAFETY: as above. */}
			<Island
				component={SessionOverlaysPort}
				props={{ sessionDetail: detailOf(overlay) as never, taskDiffReview: null }}
				onEmit={noop}
			/>
		</Scoped>
	),
})

export const ReactClosed = withReact({})
export const PortClosed = withPort({})
export const ReactBypass = withReact({ bypassDialogOpen: true })
export const PortBypass = withPort({ bypassDialogOpen: true })
export const ReactNudge = withReact({ bypassNudgeOpen: true })
export const PortNudge = withPort({ bypassNudgeOpen: true })
export const ReactIterate = withReact({ iterateDialogOpen: true })
export const PortIterate = withPort({ iterateDialogOpen: true })
export const ReactInterrupt = withReact({ interrupt: true })
export const PortInterrupt = withPort({ interrupt: true })
export const ReactLaunchDaemon = withReact({ launchModalOpen: true })
export const PortLaunchDaemon = withPort({ launchModalOpen: true })
export const ReactToolResult = withReact({ toolModal: true })
export const PortToolResult = withPort({ toolModal: true })
