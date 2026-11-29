import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { useSessionOnboardingStore } from '@/hooks/stores/sessionOnboardingStore'
import { DISMISSED_TIP_TYPES_KEY, TIP_MODAL_SHOWN_SESSIONS_KEY, TIPS_SILENCED_KEY } from '@/lib/preferences'

import { WiredPhaseTipModal } from '../WiredPhaseTipModal'
import { WiredPhaseTipModal as WiredPhaseTipModalPort } from '../WiredPhaseTipModal.ui'

const meta = { title: 'Ports/WiredPhaseTipModal', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const SESSION_ID = 'session-1'

// The dialog reads the hotkey scopes of the nearest provider: the Island's tree reads them from the bridge, so the provider's context is published over the preview's.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: React.ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		{children}
	</HotkeysProvider>
)

const events = (skill: string): readonly ConversationEvent[] => [
	{
		id: 'event-1',
		sessionId: SESSION_ID,
		eventType: 'tool_call',
		createdAt: new Date(0),
		toolName: 'Skill',
		toolInputJson: JSON.stringify({ skill }),
		isCompleted: true,
	},
]

interface Variant {
	readonly skill: string
	readonly tipsSilenced?: boolean
	readonly shownSessions?: readonly string[]
	readonly dismissedTipTypes?: readonly string[]
}

// The three preferences are the app's localStorage keys, and the suppression is a store: set before the first render.
function prepare(variant: Variant) {
	window.localStorage.setItem(TIPS_SILENCED_KEY, JSON.stringify(variant.tipsSilenced ?? false))
	window.localStorage.setItem(TIP_MODAL_SHOWN_SESSIONS_KEY, JSON.stringify(variant.shownSessions ?? []))
	window.localStorage.setItem(DISMISSED_TIP_TYPES_KEY, JSON.stringify(variant.dismissedTipTypes ?? []))
	useSessionOnboardingStore.setState({ phaseTipSuppressedForMount: false })
}

const withReact = (variant: Variant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<Scoped>
				<WiredPhaseTipModal session={{ id: SESSION_ID }} events={events(variant.skill)} />
			</Scoped>
		)
	},
})

const withPort = (variant: Variant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<Scoped>
				<Island
					component={WiredPhaseTipModalPort}
					props={{ session: { id: SESSION_ID }, events: events(variant.skill) }}
				/>
			</Scoped>
		)
	},
})

const RESEARCH: Variant = { skill: 'rpi:create-research' }
const SILENCED: Variant = { skill: 'rpi:create-research', tipsSilenced: true }
const SHOWN: Variant = { skill: 'rpi:create-research', shownSessions: [SESSION_ID] }
const DISMISSED_TYPE: Variant = { skill: 'rpi:create-research', dismissedTipTypes: ['research'] }
const DESIGN: Variant = { skill: 'rpi:create-design-discussion' }

export const ReactResearch = withReact(RESEARCH)
export const PortResearch = withPort(RESEARCH)
export const ReactDesign = withReact(DESIGN)
export const PortDesign = withPort(DESIGN)
export const ReactTipsSilenced = withReact(SILENCED)
export const PortTipsSilenced = withPort(SILENCED)
export const ReactSessionShown = withReact(SHOWN)
export const PortSessionShown = withPort(SHOWN)
export const ReactTypeDismissed = withReact(DISMISSED_TYPE)
export const PortTypeDismissed = withPort(DISMISSED_TYPE)
