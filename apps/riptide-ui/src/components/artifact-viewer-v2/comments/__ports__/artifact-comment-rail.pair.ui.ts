import { Html } from '@effect/ui/html'
import {
	editComment,
	RAIL_PAIR_USER,
	RailPairVariant,
	scenarioOf,
	submitReply,
} from '@humanlayer/ui/components/__ports__/artifact-comment-rail-composition.pair.ui'
import { Schema } from 'effect'

import { ArtifactCommentRail } from '../ArtifactCommentRail.ui'

// One artifact per scenario, so each remembers its own completion filter.
export const railArtifactIdOf = (variant: typeof RailPairVariant.Type) => `rail-pair-${variant}`

const noop = () => undefined

// The rail as the viewer draws it for a signed-in review with no per-thread delivery.
export const ArtifactCommentRailDemo = Html.component({
	name: 'ArtifactCommentRailDemo',
	props: Schema.Struct({ variant: RailPairVariant }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { variant } = h.props
		const scenario = scenarioOf(variant)
		const live = scenario.interactive
		return ArtifactCommentRail(h, {
			props: {
				artifactId: railArtifactIdOf(variant),
				fileName: 'doc.md',
				delivery: null,
				threads: scenario.threads,
				resolvedThreads: scenario.resolvedThreads,
				replyComposerRootId: scenario.replyComposerRootId,
				submitReply: live ? submitReply : undefined,
				canResolveThread: live,
				canReopenThread: live,
				currentUserId: RAIL_PAIR_USER,
				currentUserDisplayName: 'Dana Reviewer',
				editComment: live ? editComment : undefined,
				deleteComment: live ? async () => {} : undefined,
				canInspectGuestIdentity: live,
				deepLinkReveal: null,
			},
			onEmit: {
				RequestedActivateThread: noop,
				HoveredThread: noop,
				RequestedOpenReplyComposer: noop,
				RequestedCloseReplyComposer: noop,
				RequestedResolveThread: noop,
				RequestedReopenThread: noop,
				RequestedInspectGuestIdentity: noop,
				AppliedDeepLinkReveal: noop,
				RequestedCopyThreadLink: noop,
			},
		})
	},
})
