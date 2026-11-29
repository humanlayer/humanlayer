import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import { writeCommentVisibilityPreference } from '@humanlayer/ui/artifact-viewer-v2'
import {
	editComment,
	RAIL_PAIR_USER,
	type RailPairVariant,
	railFrame,
	scenarioOf,
	submitReply,
} from '@humanlayer/ui/components/__ports__/artifact-comment-rail-composition.pair.ui'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'

import { ArtifactCommentRail } from '../ArtifactCommentRail'
import { ArtifactCommentRailDemo, railArtifactIdOf } from './artifact-comment-rail.pair.ui'

const meta = { title: 'Ports/ArtifactCommentRail', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The delete dialog's boundary reads the hotkey scopes of the nearest provider: the Island's tree reads them from the bridge.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		<div style={railFrame}>{children}</div>
	</HotkeysProvider>
)

// The completion filter is the artifact's remembered one: set before the first render.
const prepare = (variant: RailPairVariant) => {
	writeCommentVisibilityPreference(railArtifactIdOf(variant), scenarioOf(variant).visibility)
}

const withReact = (variant: RailPairVariant): Story => ({
	render: () => {
		prepare(variant)
		const scenario = scenarioOf(variant)
		const live = scenario.interactive
		return (
			<Scoped>
				<ArtifactCommentRail
					artifactId={railArtifactIdOf(variant)}
					fileName="doc.md"
					delivery={null}
					threads={scenario.threads}
					resolvedThreads={scenario.resolvedThreads}
					activateThread={noop}
					hoverThread={noop}
					railRef={{ current: null }}
					replyComposerRootId={scenario.replyComposerRootId}
					openReplyComposer={noop}
					closeReplyComposer={noop}
					submitReply={live ? submitReply : undefined}
					resolveThread={live ? noop : undefined}
					reopenThread={live ? noop : undefined}
					currentUserDisplayName="Dana Reviewer"
					currentUserAvatarUrl={undefined}
					currentUserId={RAIL_PAIR_USER}
					editComment={live ? editComment : undefined}
					deleteComment={live ? async () => {} : undefined}
					onInspectGuestIdentity={live ? noop : undefined}
					deepLinkReveal={null}
					onDeepLinkRevealApplied={noop}
					copyThreadLink={noop}
				/>
			</Scoped>
		)
	},
})

const withPort = (variant: RailPairVariant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<Scoped>
				<Island component={ArtifactCommentRailDemo} props={{ variant }} />
			</Scoped>
		)
	},
})

export const ReactOpen = withReact('open')
export const PortOpen = withPort('open')
export const ReactAll = withReact('all')
export const PortAll = withPort('all')
export const ReactResolved = withReact('resolved')
export const PortResolved = withPort('resolved')
export const ReactEmpty = withReact('empty')
export const PortEmpty = withPort('empty')
export const ReactComposer = withReact('composer')
export const PortComposer = withPort('composer')
export const ReactReadonly = withReact('readonly')
export const PortReadonly = withPort('readonly')
