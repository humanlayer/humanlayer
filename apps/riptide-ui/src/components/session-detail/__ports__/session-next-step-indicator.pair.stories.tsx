import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { SessionDetailContext } from '../session-detail-context'
import type { SessionDetailContextValue } from '../SessionDetailProvider'
import { SessionNextStepIndicator } from '../SessionNextStepIndicator'
import { SessionNextStepIndicatorPairDemo, type SessionNextStepIndicatorPairProps } from './session-next-step-indicator.pair.ui'

const meta = { title: 'Ports/SessionNextStepIndicator', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

type PairProps = typeof SessionNextStepIndicatorPairProps.Type

const base: PairProps = {
	sessionStatus: 'ready_for_input',
	isRunning: false,
	mostRecentNextStepLabel: 'implement',
	isAutoAdvanceEnabled: false,
	autoAdvanceNextStepName: undefined,
	siblingSessionId: null,
}

// What the indicator reads of the session detail page's context.
const contextOf = (props: PairProps) => {
	const value = {
		session: { status: props.sessionStatus },
		conversation: { nextStepEventIds: ['event-1'], mostRecentNextStepLabel: props.mostRecentNextStepLabel },
		isRunning: props.isRunning,
		autoAdvance: {
			isAutoAdvanceEnabled: props.isAutoAdvanceEnabled,
			autoAdvanceConfig: { nextStepName: props.autoAdvanceNextStepName },
		},
		nextStep: {
			siblingSessionId: props.siblingSessionId,
			dismissedNextStepEventId: null,
			handleScrollToNextStep: () => {},
		},
		virtualizerRef: { current: null },
		scrollContainerRef: { current: null },
	}
	// SAFETY: the indicator reads only the fields above of the context.
	return value as SessionDetailContextValue
}

const reactIndicator = (props: PairProps) => (
	<SessionDetailContext.Provider value={contextOf(props)}>
		<div className="relative h-40 w-[480px] border">
			<SessionNextStepIndicator />
		</div>
	</SessionDetailContext.Provider>
)

const portIndicator = (props: PairProps) => <Island component={SessionNextStepIndicatorPairDemo} props={props} />

const pair = (name: string, overrides: Partial<PairProps>): Record<string, Story> => ({
	[`React${name}`]: { render: () => reactIndicator({ ...base, ...overrides }) },
	[`Port${name}`]: { render: () => portIndicator({ ...base, ...overrides }) },
})

const stories = {
	...pair('Label', {}),
	...pair('NoLabel', { mostRecentNextStepLabel: undefined }),
	...pair('AutoAdvancing', { isAutoAdvanceEnabled: true }),
	...pair('ViewSibling', {
		isAutoAdvanceEnabled: true,
		siblingSessionId: 'sibling-1',
		autoAdvanceNextStepName: 'research',
	}),
	...pair('Running', { isRunning: true }),
	...pair('NeedsApproval', { sessionStatus: 'needs_approval' }),
}

export const ReactLabel = stories.ReactLabel!
export const PortLabel = stories.PortLabel!
export const ReactNoLabel = stories.ReactNoLabel!
export const PortNoLabel = stories.PortNoLabel!
export const ReactAutoAdvancing = stories.ReactAutoAdvancing!
export const PortAutoAdvancing = stories.PortAutoAdvancing!
export const ReactViewSibling = stories.ReactViewSibling!
export const PortViewSibling = stories.PortViewSibling!
export const ReactRunning = stories.ReactRunning!
export const PortRunning = stories.PortRunning!
export const ReactNeedsApproval = stories.ReactNeedsApproval!
export const PortNeedsApproval = stories.PortNeedsApproval!
