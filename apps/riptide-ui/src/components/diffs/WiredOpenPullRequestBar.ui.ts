import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { GetGitHubStatusOutput } from '@humanlayer/riptide-api-contract/api/integrations/github/get-status'
import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import type { PullRequestBranch } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import type { ArtifactDeliveryCapability } from '@humanlayer/ui/artifact-viewer-v2'
import { OpenPullRequestBar } from '@humanlayer/ui/components/diff-review/open-pull-request-bar.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { getSessionDeliveryCapability } from '@/components/comment-delivery/useSessionDeliveryCapability'
import { sessionDeliveryCapabilityStream } from '@/components/comment-delivery/useSessionDeliveryCapability.ui'
import type { DiffFeedbackDeliveryTarget } from '@/components/diffs/delivery/use-diff-feedback-delivery'
import { offersOpenPullRequest } from '@/components/github/open-pull-request'
import { githubPanelStateOf } from '@/components/github/panel-state'
import { pullRequestBranchKey, withRecordedPullRequest } from '@/components/github/pull-request-branch'
import {
	beginOpenPullRequestDelivery,
	idleOpenPullRequestDelivery,
	type OpenPullRequestDeliveryProgress,
	openPullRequest,
} from '@/components/github/useOpenPullRequestDelivery.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { buildPrStatusResult, NO_CHECKS, type PrStatusStreamResult } from '@/hooks/session-detail/usePrStatusStream'
import { prStatusStreamKey, prStatusStreamOfKey } from '@/hooks/session-detail/usePrStatusStream.ui'
import { useOpenPullRequestBarStore } from '@/hooks/stores/openPullRequestBarStore'
import { connectIntegration } from '@/hooks/useConnectIntegrationAction.ui'
import { gitHubStatusStream } from '@/hooks/useGitHubStatus.ui'

const scopeOf = (sessionId: string | null, taskId: string): PullRequestScope =>
	sessionId === null ? { taskId } : { sessionId }

/** The session a send goes to; null on a task page, where the prompt is copied instead. */
const deliverySessionIdOf = (target: DiffFeedbackDeliveryTarget): string | null =>
	target.kind === 'session' ? target.sessionId : null

const repoLabelOf = (repoFullName: string): string => repoFullName.split('/').at(-1) ?? repoFullName

// `useDismissal`: whether the reader waved this branch's bar away, and the press that does it.
const isDismissed = (key: string): boolean => useOpenPullRequestBarStore.getState().dismissed[key] === true

const dismissalStream = (key: string) =>
	zustandStream(useOpenPullRequestBarStore, (state) => state.dismissed[key] === true)

const DismissBar = Command.make('app/open-pull-request-bar/DismissBar', { args: { key: Schema.String } }, ({ key }) =>
	Effect.sync(() => useOpenPullRequestBarStore.getState().dismiss(key)).pipe(Effect.as(Component.noop)),
)

/* ------------------------------------------------------------------------------------------------ */
/* The bar for a branch the session pushed while the organization has no GitHub installation          */
/* ------------------------------------------------------------------------------------------------ */

const ConnectRowMessage = UiSchema.TaggedEnum({
	ChangedDismissed: { dismissed: Schema.Boolean },
	ClickedConnect: {},
	ClickedDismiss: {},
})

// `void connect('github')`.
const ConnectGitHub = Command.make('app/open-pull-request-bar/ConnectGitHub', { args: {} }, () =>
	connectIntegration('github').pipe(Effect.as(Component.noop)),
)

const WiredConnectGitHubBarRow = Html.component({
	name: 'WiredConnectGitHubBarRow',
	props: Schema.Struct({ branch: opaque<PullRequestBranch>(), demoted: Schema.Boolean }),
	model: Schema.Struct({ dismissed: Schema.Boolean }),
	message: ConnectRowMessage,
	restore: false,
}).make({
	init: ($) => ({ dismissed: isDismissed(pullRequestBranchKey($.props.branch)) }),
	update: {
		ChangedDismissed: ($, { dismissed }) => $.evolve({ dismissed }),
		ClickedConnect: ($) => $.evolve({}).run(ConnectGitHub.make({})),
		ClickedDismiss: ($) => $.evolve({}).run(DismissBar.make({ key: pullRequestBranchKey($.props.branch) })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('dismissal', [pullRequestBranchKey(props.branch)], ([key]) =>
			dismissalStream(key).pipe(Stream.map((dismissed) => ConnectRowMessage.ChangedDismissed({ dismissed }))),
		),
	],
	view: (h, model) => {
		if (model.dismissed) {
			return h.text('')
		}
		const { branch, demoted } = h.props
		return OpenPullRequestBar(h, {
			repoLabel: repoLabelOf(branch.repoFullName),
			branch: branch.branch,
			kind: 'connect',
			demoted,
			onOpen: ConnectRowMessage.ClickedConnect(),
			onDismiss: ConnectRowMessage.ClickedDismiss(),
		})
	},
})

/* ------------------------------------------------------------------------------------------------ */
/* The bar for a branch with no pull request                                                          */
/* ------------------------------------------------------------------------------------------------ */

const RowMessage = UiSchema.TaggedEnum({
	ChangedPrStatus: { prStatus: opaque<PrStatusStreamResult>() },
	ChangedCapability: { capability: opaque<ArtifactDeliveryCapability>() },
	ChangedDismissed: { dismissed: Schema.Boolean },
	ClickedOpen: {},
	ClickedDismiss: {},
	CompletedOpenPullRequest: { progress: opaque<OpenPullRequestDeliveryProgress>() },
})

// The delivery's mutation function; its result is the settled progress.
const OpenPullRequest = Command.make(
	'app/open-pull-request-bar/OpenPullRequest',
	{ args: { capability: opaque<ArtifactDeliveryCapability>() } },
	({ capability }) =>
		openPullRequest({ capability, instructions: null }).pipe(
			Effect.map((progress) => RowMessage.CompletedOpenPullRequest({ progress })),
		),
)

// What `usePrStatusStream` returns before the first result.
const INITIAL_PR_STATUS = buildPrStatusResult({
	ensureError: null,
	ensureData: undefined,
	preloadFailed: false,
	hasSynced: false,
	pullRequest: null,
	checks: NO_CHECKS,
	staleSince: null,
})

const statusKeyOf = (scope: PullRequestScope, branch: PullRequestBranch): string =>
	prStatusStreamKey({ scope, repoFullName: branch.repoFullName, branch: branch.branch })

const WiredOpenPullRequestBarRow = Html.component({
	name: 'WiredOpenPullRequestBarRow',
	props: Schema.Struct({
		scope: opaque<PullRequestScope>(),
		branch: opaque<PullRequestBranch>(),
		deliverySessionId: Schema.NullOr(Schema.String),
		demoted: Schema.Boolean,
	}),
	model: Schema.Struct({
		prStatus: opaque<PrStatusStreamResult>(),
		capability: opaque<ArtifactDeliveryCapability>(),
		progress: opaque<OpenPullRequestDeliveryProgress>(),
		dismissed: Schema.Boolean,
	}),
	message: RowMessage,
	restore: false,
}).make({
	init: ($) => ({
		prStatus: INITIAL_PR_STATUS,
		capability: getSessionDeliveryCapability(null),
		progress: idleOpenPullRequestDelivery,
		dismissed: isDismissed(pullRequestBranchKey($.props.branch)),
	}),
	update: {
		ChangedPrStatus: ($, { prStatus }) => $.evolve({ prStatus }),
		ChangedCapability: ($, { capability }) => $.evolve({ capability }),
		ChangedDismissed: ($, { dismissed }) => $.evolve({ dismissed }),
		ClickedOpen: ($) => {
			const begun = beginOpenPullRequestDelivery($.model.progress)
			if (begun === null) {
				return $.model
			}
			return $.evolve({ progress: begun }).run(OpenPullRequest.make({ capability: $.model.capability }))
		},
		ClickedDismiss: ($) => $.evolve({}).run(DismissBar.make({ key: pullRequestBranchKey($.props.branch) })),
		CompletedOpenPullRequest: ($, { progress }) => $.evolve({ progress }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('pr-status', [statusKeyOf(props.scope, props.branch)], ([key]) =>
			prStatusStreamOfKey(key).pipe(Stream.map((prStatus) => RowMessage.ChangedPrStatus({ prStatus }))),
		),
		Subscription.make('delivery-capability', [props.deliverySessionId], ([sessionId]) =>
			sessionDeliveryCapabilityStream(sessionId ?? undefined).pipe(
				Stream.map((capability) => RowMessage.ChangedCapability({ capability })),
			),
		),
		Subscription.make('dismissal', [pullRequestBranchKey(props.branch)], ([key]) =>
			dismissalStream(key).pipe(Stream.map((dismissed) => RowMessage.ChangedDismissed({ dismissed }))),
		),
	],
	view: (h, model) => {
		if (model.dismissed) {
			return h.text('')
		}
		const { branch, demoted } = h.props
		const prStatus = withRecordedPullRequest(model.prStatus, branch)
		const offered = offersOpenPullRequest(
			githubPanelStateOf(prStatus.status),
			prStatus.hasPullRequest,
			prStatus.pullRequest,
		)
		// A receipt outlives the offer: the branch still has no pull request the moment after a send.
		if (!offered && !model.progress.sent) {
			return h.text('')
		}
		return OpenPullRequestBar(h, {
			repoLabel: repoLabelOf(branch.repoFullName),
			branch: branch.branch,
			kind: model.capability.kind,
			pending: model.progress.pending,
			sent: model.progress.sent,
			error: model.progress.error,
			demoted,
			onOpen: RowMessage.ClickedOpen(),
			onDismiss: RowMessage.ClickedDismiss(),
		})
	},
})

/* ------------------------------------------------------------------------------------------------ */
/* The bars of a diff                                                                                  */
/* ------------------------------------------------------------------------------------------------ */

export const WiredOpenPullRequestBarProps = Schema.Struct({
	/** Whose diff this is. The scope and the send target both follow from it. */
	target: opaque<DiffFeedbackDeliveryTarget>(),
	taskId: Schema.String,
	/** Unsent review comments are the more urgent action, so the bar goes quiet while any are open. */
	openCommentCount: Schema.Number,
})

const BarsMessage = UiSchema.TaggedEnum({
	ChangedGitHubStatus: { github: opaque<GetGitHubStatusOutput | null>() },
	ChangedBranches: { branches: opaque<ReadonlyArray<PullRequestBranch>>() },
})

// One bar per branch the diff's task is checked out on that has no pull request. Only the current branches: the rest of
// the task's are history, and a diff on screen is the work of the branch the session holds now. A reader without the
// GitHub tab gets nothing, and the branch query does not run for them.
// Draw it as `WiredOpenPullRequestBar(h, { props: { target, taskId, openCommentCount } })`.
// With branches it draws a `display: contents` wrapper around its bars, because a component's view is one node.
export const WiredOpenPullRequestBar = Html.component({
	name: 'WiredOpenPullRequestBar',
	props: WiredOpenPullRequestBarProps,
	model: Schema.Struct({
		github: opaque<GetGitHubStatusOutput | null>(),
		branches: opaque<ReadonlyArray<PullRequestBranch>>(),
	}),
	message: BarsMessage,
	restore: false,
}).make({
	init: () => ({ github: null, branches: [] }),
	update: {
		ChangedGitHubStatus: ($, { github }) => $.evolve({ github }),
		ChangedBranches: ($, { branches }) => $.evolve({ branches }),
	},
	subscriptions: ({ props, model }) => {
		const sessionId = deliverySessionIdOf(props.target)
		return [
			Subscription.make(
				'github-status',
				gitHubStatusStream().pipe(Stream.map((github) => BarsMessage.ChangedGitHubStatus({ github }))),
			),
			model.github !== null &&
				Subscription.make('branches', [sessionId, props.taskId], ([sessionId, taskId]) =>
					apiQueryStream(({ queryClient }) => ({
						...queryClient.integrations.github.pullRequests.listPullRequestBranches.queryOptions({
							input: scopeOf(sessionId, taskId),
							context: { silent: true },
						}),
						retry: false,
						staleTime: 30_000,
						refetchOnWindowFocus: true,
					})).pipe(
						Stream.map((query) => BarsMessage.ChangedBranches({ branches: query.data?.branches ?? [] })),
					),
				),
		]
	},
	view: (h, model) => {
		const { github } = model
		if (github === null || github.status === 'disabled') {
			return h.text('')
		}
		const currentBranches = model.branches.filter((branch) => branch.isCurrent)
		const demoted = h.props.openCommentCount > 0
		if (github.status === 'not_connected') {
			// The ask goes to whoever can act on it; a member gets the tab's explanation instead.
			if (!github.isAdmin || currentBranches.length === 0) {
				return h.text('')
			}
			return h.div
				.class('contents')
				.children(
					currentBranches.map((branch) =>
						WiredConnectGitHubBarRow(h, { key: pullRequestBranchKey(branch), props: { branch, demoted } }),
					),
				)
		}
		const sessionId = deliverySessionIdOf(h.props.target)
		const scope = scopeOf(sessionId, h.props.taskId)
		const installed = currentBranches.filter((branch) => branch.installed !== false)
		if (installed.length === 0) {
			return h.text('')
		}
		return h.div.class('contents').children(
			installed.map((branch) =>
				WiredOpenPullRequestBarRow(h, {
					key: pullRequestBranchKey(branch),
					props: { scope, branch, deliverySessionId: sessionId, demoted },
				}),
			),
		)
	},
})
