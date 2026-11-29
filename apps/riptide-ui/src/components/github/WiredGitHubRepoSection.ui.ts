import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import type { ArtifactDeliveryCapability } from '@humanlayer/ui/artifact-viewer-v2'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { getSessionDeliveryCapability } from '@/components/comment-delivery/useSessionDeliveryCapability'
import { sessionDeliveryCapabilityStream } from '@/components/comment-delivery/useSessionDeliveryCapability.ui'
import { buildPrStatusResult, NO_CHECKS, type PrStatusStreamResult } from '@/hooks/session-detail/usePrStatusStream'
import { prStatusStreamKey, prStatusStreamOfKey } from '@/hooks/session-detail/usePrStatusStream.ui'
import { githubPanelSectionKey } from '@/hooks/stores/githubPanelStore'
import { reportGitHubPanelSectionStream } from '@/hooks/stores/githubPanelStore.ui'

import { GitHubRepoSection } from './GitHubRepoSection.ui'
import {
	earlierPullRequestsOf,
	pullRequestBranchKey,
	pullRequestScopeKey,
	withRecordedPullRequest,
} from './pull-request-branch'
import { SessionGitHubPanel } from './SessionGitHubPanel.ui'
import { SidebarWidgetGitHub } from './SidebarWidgetGitHub.ui'
import {
	idlePrPromptDelivery,
	prPromptDeliveryViewOf,
	type PrPromptDeliveryProgress,
	requestPrPromptSend,
	sendPrPrompt,
} from './usePrPromptDelivery.ui'

const CheckSelection = Schema.NullOr(Schema.Array(Schema.String))

const SectionProps = {
	scope: opaque<PullRequestScope>(),
	branch: opaque<PullRequestBranch>(),
}

// `onOpenChange(open)` of the section's header.
const SectionEvents = UiSchema.TaggedEnum({ RequestedChangeOpen: { open: Schema.Boolean } })

const sectionKeyOf = (scope: PullRequestScope, branch: PullRequestBranch) =>
	githubPanelSectionKey(pullRequestScopeKey(scope), pullRequestBranchKey(branch))

const WiredStreamedGitHubRepoSectionProps = Schema.Struct({
	...SectionProps,
	hideRepoHeader: Schema.Boolean,
	deliverySessionId: Schema.NullOr(Schema.String),
})

const WiredStreamedGitHubRepoSectionMessage = UiSchema.TaggedEnum({
	ChangedPrStatus: { prStatus: opaque<PrStatusStreamResult>() },
	ChangedCapability: { capability: opaque<ArtifactDeliveryCapability>() },
	ChangedOpenSection: { open: Schema.Boolean },
	RequestedSendChecks: { selection: CheckSelection },
	CompletedSendPrPrompt: { progress: opaque<PrPromptDeliveryProgress>() },
})
const StreamedMessage = WiredStreamedGitHubRepoSectionMessage

// The prompt behind a failing check: its mutation function; the result is the settled progress.
const SendPrPrompt = Command.make(
	'app/github/SendPrPrompt',
	{ args: { capability: opaque<ArtifactDeliveryCapability>(), text: Schema.String } },
	({ capability, text }) =>
		sendPrPrompt({ capability, text }).pipe(
			Effect.map((progress) => StreamedMessage.CompletedSendPrPrompt({ progress })),
		),
)

// What the hook returned before the stream had answered: nothing known, nothing reachable yet.
const HYDRATING: PrStatusStreamResult = buildPrStatusResult({
	ensureError: null,
	ensureData: undefined,
	preloadFailed: false,
	hasSynced: false,
	pullRequest: null,
	checks: NO_CHECKS,
	staleSince: null,
})

// `WiredStreamedGitHubRepoSection`: the section with its stream open, drawn while the section is open or has no header.
// Draw it as `WiredStreamedGitHubRepoSection(h, { props: { scope, branch, hideRepoHeader, deliverySessionId }, onEmit })`.
const WiredStreamedGitHubRepoSection = Html.component({
	name: 'WiredStreamedGitHubRepoSection',
	props: WiredStreamedGitHubRepoSectionProps,
	model: Schema.Struct({
		prStatus: opaque<PrStatusStreamResult>(),
		capability: opaque<ArtifactDeliveryCapability>(),
		progress: opaque<PrPromptDeliveryProgress>(),
	}),
	message: WiredStreamedGitHubRepoSectionMessage,
	events: SectionEvents,
	restore: false,
}).make({
	init: () => ({
		prStatus: HYDRATING,
		capability: getSessionDeliveryCapability(null),
		progress: idlePrPromptDelivery,
	}),
	update: {
		ChangedPrStatus: ($, { prStatus }) => $.evolve({ prStatus }),
		ChangedCapability: ($, { capability }) => $.evolve({ capability }),
		ChangedOpenSection: ($, { open }) => $.emit(SectionEvents.RequestedChangeOpen({ open })),
		RequestedSendChecks: ($, { selection }) => {
			const prStatus = withRecordedPullRequest($.model.prStatus, $.props.branch)
			const step = requestPrPromptSend($.model.progress, {
				pullRequest: prStatus.pullRequest,
				checks: prStatus.checks,
				selection,
			})
			if (step.text === null) {
				return $.evolve({ progress: step.progress })
			}
			return $.evolve({ progress: step.progress }).run(
				SendPrPrompt.make({ capability: $.model.capability, text: step.text }),
			)
		},
		CompletedSendPrPrompt: ($, { progress }) => $.evolve({ progress }),
	},
	subscriptions: ({ props, model }) => {
		const { scope, branch } = props
		const prStatus = withRecordedPullRequest(model.prStatus, branch)
		return [
			Subscription.make(
				'pr-status',
				[prStatusStreamKey({ scope, repoFullName: branch.repoFullName, branch: branch.branch })],
				([key]) =>
					prStatusStreamOfKey(key).pipe(
						Stream.map((next) => StreamedMessage.ChangedPrStatus({ prStatus: next })),
					),
			),
			Subscription.make('delivery-capability', [props.deliverySessionId], ([sessionId]) =>
				sessionDeliveryCapabilityStream(sessionId ?? undefined).pipe(
					Stream.map((capability) => StreamedMessage.ChangedCapability({ capability })),
				),
			),
			Subscription.make(
				'report-section',
				[sectionKeyOf(scope, branch), prStatus.available, prStatus.failingCheckCount],
				([key, available, failingCheckCount]) =>
					reportGitHubPanelSectionStream(key, available, failingCheckCount),
			),
		]
	},
	view: (h, model) => {
		const { scope, branch, hideRepoHeader, deliverySessionId } = h.props
		const prStatus = withRecordedPullRequest(model.prStatus, branch)
		const delivery = prPromptDeliveryViewOf(model.progress, deliverySessionId, model.capability.kind)

		// No early return on `available`: a branch the tab listed keeps its section and says what it
		// knows. Removing a section already on screen reads as the branch having gone away.
		const panel = SessionGitHubPanel(h, {
			props: {
				scope,
				prStatus,
				delivery,
				deliverySessionId,
				earlierPullRequests: earlierPullRequestsOf(branch, prStatus.pullRequest),
			},
			onEmit: { RequestedSendChecks: ({ selection }) => StreamedMessage.RequestedSendChecks({ selection }) },
		})
		if (hideRepoHeader) {
			return panel
		}
		return GitHubRepoSection(h, {
			name: branch.repoFullName,
			branch: branch.branch,
			isCurrent: branch.isCurrent,
			failingCheckCount: prStatus.failingCheckCount,
			pullRequest: prStatus.pullRequest,
			open: true,
			onOpenChange: (open) => StreamedMessage.ChangedOpenSection({ open }),
			children: [panel],
		})
	},
})

const WiredRecordedGitHubRepoSectionMessage = UiSchema.TaggedEnum({ ChangedOpenSection: { open: Schema.Boolean } })

// A shut section costs no stream: it renders the pull request the server recorded for the branch.
// Draw it as `WiredRecordedGitHubRepoSection(h, { props: { scope, branch }, onEmit })`.
const WiredRecordedGitHubRepoSection = Html.component({
	name: 'WiredRecordedGitHubRepoSection',
	props: Schema.Struct(SectionProps),
	model: Schema.Struct({}),
	message: WiredRecordedGitHubRepoSectionMessage,
	events: SectionEvents,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ChangedOpenSection: ($, { open }) => $.emit(SectionEvents.RequestedChangeOpen({ open })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('report-section', [sectionKeyOf(props.scope, props.branch)], ([key]) =>
			reportGitHubPanelSectionStream(key, true, 0),
		),
	],
	view: (h) => {
		const { branch } = h.props
		return GitHubRepoSection(h, {
			name: branch.repoFullName,
			branch: branch.branch,
			isCurrent: branch.isCurrent,
			failingCheckCount: 0,
			pullRequest: branch.pullRequest,
			open: false,
			onOpenChange: (open) => WiredRecordedGitHubRepoSectionMessage.ChangedOpenSection({ open }),
			children: [
				SidebarWidgetGitHub(h, {
					pullRequest: branch.pullRequest,
					branch: branch.branch,
					hasPullRequest: branch.pullRequest !== null,
					checks: NO_CHECKS,
					state: 'recorded',
				}),
			],
		})
	},
})

export const WiredGitHubRepoSectionProps = Schema.Struct({
	...SectionProps,
	hideRepoHeader: Schema.Boolean,
	/** How the tab's branch list wants the section to start: open for the session's current branches only. */
	preferOpen: Schema.Boolean,
	/** The session a send goes to; null on a task page, which has none. */
	deliverySessionId: Schema.NullOr(Schema.String),
})

const WiredGitHubRepoSectionMessage = UiSchema.TaggedEnum({ ChangedOpenedByUser: { open: Schema.Boolean } })

/**
 * One repository and branch in the GitHub tab. Draw it as
 * `WiredGitHubRepoSection(h, { key: pullRequestBranchKey(branch), props: { scope, branch, hideRepoHeader, preferOpen, deliverySessionId } })`.
 * Open (or headerless) it streams the branch's status; shut it shows the recorded pull request and costs no stream.
 */
export const WiredGitHubRepoSection = Html.component({
	name: 'WiredGitHubRepoSection',
	props: WiredGitHubRepoSectionProps,
	model: Schema.Struct({ openedByUser: Schema.NullOr(Schema.Boolean) }),
	message: WiredGitHubRepoSectionMessage,
	restore: false,
}).make({
	init: () => ({ openedByUser: null }),
	update: {
		ChangedOpenedByUser: ($, { open }) => $.evolve({ openedByUser: open }),
	},
	view: (h, model) => {
		const { scope, branch, hideRepoHeader, preferOpen, deliverySessionId } = h.props
		const open = model.openedByUser ?? preferOpen
		const onEmit = {
			RequestedChangeOpen: ({ open: requested }: { readonly open: boolean }) =>
				WiredGitHubRepoSectionMessage.ChangedOpenedByUser({ open: requested }),
		}

		if (hideRepoHeader || open) {
			return WiredStreamedGitHubRepoSection(h, {
				props: { scope, branch, hideRepoHeader, deliverySessionId },
				onEmit,
			})
		}
		return WiredRecordedGitHubRepoSection(h, { props: { scope, branch }, onEmit })
	},
})
