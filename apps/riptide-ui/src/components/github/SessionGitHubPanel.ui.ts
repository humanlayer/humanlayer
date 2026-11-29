import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { PrStatusStreamResult } from '@/hooks/session-detail/usePrStatusStream'

import type { EarlierPullRequest } from './EarlierPullRequests'
import { EarlierPullRequests } from './EarlierPullRequests.ui'
import { offersOpenPullRequestInPanel } from './open-pull-request'
import { githubPanelStateOf } from './panel-state'
import { CheckDeliveryProps } from './PullRequestChecksBlock.ui'
import { SidebarWidgetGitHub } from './SidebarWidgetGitHub.ui'
import { WiredGitHubPermissionPrompt } from './WiredGitHubPermissionPrompt.ui'
import { WiredOpenPullRequestRow } from './WiredOpenPullRequestRow.ui'
import { WiredPullRequestMergeRow } from './WiredPullRequestMergeRow.ui'

const CheckSelection = Schema.NullOr(Schema.Array(Schema.String))

export const SessionGitHubPanelProps = Schema.Struct({
	scope: opaque<PullRequestScope>(),
	prStatus: opaque<PrStatusStreamResult>(),
	// The data half of `PrPromptDelivery`; its `sendChecks` is the `RequestedSendChecks` event.
	delivery: Schema.NullOr(CheckDeliveryProps),
	deliverySessionId: Schema.NullOr(Schema.String),
	earlierPullRequests: opaque<readonly EarlierPullRequest[]>(),
})

export const SessionGitHubPanelMessage = UiSchema.TaggedEnum({
	ClickedSendChecks: { selection: CheckSelection },
})

export const SessionGitHubPanelEvents = UiSchema.TaggedEnum({
	RequestedSendChecks: { selection: CheckSelection },
})

/**
 * One branch's pull request panel inside the GitHub tab. Draw it as
 * `SessionGitHubPanel(h, { props: { scope, prStatus, delivery, deliverySessionId, earlierPullRequests }, onEmit })`.
 */
export const SessionGitHubPanel = Html.component({
	name: 'SessionGitHubPanel',
	props: SessionGitHubPanelProps,
	model: Schema.Struct({}),
	message: SessionGitHubPanelMessage,
	events: SessionGitHubPanelEvents,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ClickedSendChecks: ($, { selection }) => $.emit(SessionGitHubPanelEvents.RequestedSendChecks({ selection })),
	},
	view: (h) => {
		const { scope, prStatus, delivery, deliverySessionId, earlierPullRequests } = h.props
		if (prStatus.status === 'permission_required') {
			return WiredGitHubPermissionPrompt(h, { props: {} })
		}
		const { pullRequest, repoFullName, branch } = prStatus
		const state = githubPanelStateOf(prStatus.status)
		return SidebarWidgetGitHub(h, {
			pullRequest,
			branch,
			hasPullRequest: prStatus.hasPullRequest,
			checks: prStatus.checks,
			state,
			staleSince: prStatus.staleSince,
			delivery:
				delivery === null
					? null
					: {
							kind: delivery.kind,
							pending: delivery.pending,
							pendingSelection: delivery.pendingSelection,
							error: delivery.error,
						},
			onSendChecks: (selection) => SessionGitHubPanelMessage.ClickedSendChecks({ selection }),
			// The two ends of a branch's life share the bottom slot: the one control that can open a pull request, then the one that can land it. Never both.
			children: [
				offersOpenPullRequestInPanel(state, prStatus.hasPullRequest, pullRequest)
					? WiredOpenPullRequestRow(h, { props: { sessionId: deliverySessionId } })
					: null,
				// A row from a delivery, or recorded before the panel query first ran, has no merge state yet; it needs live checks to judge one.
				state === 'live' && pullRequest?.merge && repoFullName && branch
					? WiredPullRequestMergeRow(h, {
							props: {
								scope,
								repoFullName,
								branch,
								pullRequest,
								merge: pullRequest.merge,
								checks: prStatus.checks,
							},
						})
					: null,
				EarlierPullRequests(h, { pullRequests: earlierPullRequests }),
			],
		})
	},
})
