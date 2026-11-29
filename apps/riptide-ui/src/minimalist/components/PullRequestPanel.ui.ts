import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type {
	MergeMethod,
	PullRequestBranch,
} from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/list-branches'
import type { CheckRowType } from '@humanlayer/streams/pr-status'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { ArrowUpRight, Circle, GitMerge, GitPullRequest, X } from 'lucide'

import { groupChecks } from '@/components/github/check-groups'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { buildPrStatusResult, NO_CHECKS, type PrStatusStreamResult } from '@/hooks/session-detail/usePrStatusStream'
import { prStatusStreamKey, prStatusStreamOfKey } from '@/hooks/session-detail/usePrStatusStream.ui'
import { sessionOf, sessionStream } from '@/minimalist/lib/data.ui'
import { type GitPrefs, readGitPrefs } from '@/minimalist/lib/git-prefs'
import { gitPrefsStream } from '@/minimalist/lib/git-prefs.ui'
import { pullRequestPrompt } from '@/minimalist/lib/git-prompts'
import { type TaskPullRequest, retryTaskPullRequest, taskPullRequestStream } from '@/minimalist/lib/pull-requests.ui'
import { askToast, sendToSession } from '@/minimalist/lib/send'
import { isBusy } from '@/minimalist/lib/status'
import {
	ActionState,
	canRunAction,
	idleAction,
	RunAction,
	settledAction,
	startedAction,
} from '@/minimalist/lib/use-action.ui'
import type { RiptideApiClient } from '@/orpc/client'

import { CopyButton } from './CopyButton.ui'

type PullRequest = NonNullable<PullRequestBranch['pullRequest']>

type Mutation = Parameters<RiptideApiClient['integrations']['github']['pullRequests']['mutate']>[0]['mutation']

type SessionRead = Stream.Success<ReturnType<typeof sessionStream>>

const MERGE_LABELS: Record<MergeMethod, string> = {
	SQUASH: 'Squash and merge',
	REBASE: 'Rebase and merge',
	MERGE: 'Merge',
}

const ASK_FAILURE = 'Could not send that to the agent. Try again.'

export function reviewSummary(decision: string | null | undefined): { label: string; tone: string } {
	switch (decision) {
		case 'APPROVED':
			return { label: 'Approved', tone: 'add' }
		case 'CHANGES_REQUESTED':
			return { label: 'Changes requested', tone: 'del' }
		case 'REVIEW_REQUIRED':
			return { label: 'Waiting for review', tone: 'muted' }
		default:
			return { label: 'No reviews yet', tone: 'muted' }
	}
}

export function prStateLabel(state: string, draft: boolean): string {
	if (state === 'merged') {
		return 'Merged'
	}
	if (state === 'closed') {
		return 'Closed'
	}
	return draft ? 'Draft' : 'Open'
}

// `useAskAgent`'s `ask`: a busy session queues the message. The toast to show comes back with the result.
export const askAgent = <Msg>(
	input: { sessionId: string | null; text: () => string; running: boolean; toast: ReturnType<typeof askToast> },
	settled: (result: { ok: boolean; toast: string }) => Msg,
) =>
	RunAction.make({
		action: async () => {
			if (!input.sessionId) {
				throw new Error('No session to send to')
			}
			await sendToSession(readApi().client, input.sessionId, input.text(), input.running ? 'queue' : 'send')
		},
	}).pipe(
		Command.map((ok) =>
			settled({ ok, toast: ok ? (input.running ? input.toast.queued : input.toast.sent) : ASK_FAILURE }),
		),
	)

export const runningOf = (read: SessionRead): boolean => {
	const session = sessionOf(read)
	return session ? isBusy(session.status) : false
}

const RetryPullRequest = Command.make(
	'app/minimalist/RetryPullRequest',
	{ args: { taskId: Schema.String } },
	({ taskId }) => retryTaskPullRequest(taskId).pipe(Effect.as(Component.noop)),
)

// -- No pull request yet ---------------------------------------------------------------------------------------------

const NoPullRequestProps = Schema.Struct({
	branch: Schema.NullOr(opaque<PullRequestBranch>()),
	sessionId: Schema.NullOr(Schema.String),
})

const NoPullRequestEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

const NoPullRequestMessage = UiSchema.TaggedEnum({
	ChangedSession: { read: opaque<SessionRead>() },
	ClickedAsk: {},
	SettledAsk: { ok: Schema.Boolean, toast: Schema.String },
})

const NoPullRequest = Html.component({
	name: 'PullRequestNone',
	props: NoPullRequestProps,
	model: Schema.Struct({ session: opaque<SessionRead>(), agent: ActionState }),
	message: NoPullRequestMessage,
	events: NoPullRequestEvents,
	restore: false,
}).make({
	init: () => ({ session: noLiveQueryRead(), agent: idleAction }),
	update: {
		ChangedSession: ($, { read }) => $.evolve({ session: read }),
		ClickedAsk: ($) =>
			canRunAction($.model.agent)
				? $.evolve({ agent: startedAction }).run(
						askAgent(
							{
								sessionId: $.props.sessionId,
								text: () => pullRequestPrompt(readGitPrefs().draftPullRequests, ''),
								running: runningOf($.model.session),
								toast: askToast('Open a PR'),
							},
							NoPullRequestMessage.SettledAsk,
						),
					)
				: $.model,
		SettledAsk: ($, { ok, toast }) =>
			$.evolve({ agent: settledAction('toast', ok, toast) }).emit(
				NoPullRequestEvents.RequestedToast({ text: toast }),
			),
	},
	subscriptions: ({ props }) => [
		Subscription.make('session', [props.sessionId], ([sessionId]) =>
			sessionStream(sessionId).pipe(Stream.map((read) => NoPullRequestMessage.ChangedSession({ read }))),
		),
	],
	view: (h, model) => {
		const { branch, sessionId } = h.props
		return h.div.class('pr-empty').children(
			Icon(h, 'GitPullRequest', GitPullRequest, { class: 'i', strokeWidth: 1.4 }),
			h.b.children('No pull request yet'),
			h.div
				.class('d')
				.children(
					branch
						? `The agent is working on ${branch.branch} in ${branch.repoFullName}. The PR shows up here once it opens.`
						: 'PRs the agent opens for this task show up here, with checks and reviews.',
				),
			h.button
				.attrs({ type: 'button' })
				.class('btn')
				.disabled(!sessionId || model.agent.pending)
				.on('click', NoPullRequestMessage.ClickedAsk())
				.children('Ask the agent to open one'),
		)
	},
})

// -- A pull request's checks, reviews and merge controls -------------------------------------------------------------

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

const DetailProps = Schema.Struct({
	taskId: Schema.String,
	sessionId: Schema.NullOr(Schema.String),
	branch: opaque<PullRequestBranch>(),
	pullRequest: opaque<PullRequest>(),
})

export const PullRequestDetailEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

const DetailMessage = UiSchema.TaggedEnum({
	ChangedPrStatus: { prStatus: opaque<PrStatusStreamResult>() },
	ChangedSession: { read: opaque<SessionRead>() },
	ChangedGitPrefs: { prefs: opaque<GitPrefs>() },
	RequestedToastCopy: { text: Schema.String },
	ClickedFixChecks: {},
	ClickedAddressReview: {},
	ClickedMarkReady: {},
	ClickedMerge: {},
	ClickedUpdateBranch: {},
	ClickedResolveConflicts: {},
	SettledMutation: { ok: Schema.Boolean, failure: Schema.String },
	SettledAsk: { ok: Schema.Boolean, toast: Schema.String },
})

const DetailModel = Schema.Struct({
	prStatus: opaque<PrStatusStreamResult>(),
	session: opaque<SessionRead>(),
	gitPrefs: opaque<GitPrefs>(),
	action: ActionState,
	agent: ActionState,
})

type DetailModel = typeof DetailModel.Type
type DetailProps = typeof DetailProps.Type
type DetailUpdate = Component.Update<
	DetailModel,
	typeof DetailMessage.Type,
	typeof PullRequestDetailEvents.Type,
	DetailProps
>

// Everything the view and the buttons derive from the live status, the recorded pull request and the prefs.
const detailOf = (model: DetailModel, props: DetailProps) => {
	const pr = model.prStatus.pullRequest ?? props.pullRequest
	const merge = pr.merge
	const preferred = model.gitPrefs.mergeMethod
	const method = preferred === 'github' ? (merge?.viewerDefaultMergeMethod ?? 'SQUASH') : preferred
	return {
		pr,
		checks: groupChecks(model.prStatus.checks),
		merge,
		open: pr.state === 'open',
		reviews: pr.changesRequestedReviews ?? [],
		method,
		busy: model.action.pending || model.agent.pending,
	}
}

const mutatePullRequest = (props: DetailProps, number: number, mutation: Mutation, failure: string) =>
	RunAction.make({
		action: () =>
			readApi().client.integrations.github.pullRequests.mutate({
				taskId: props.taskId,
				repoFullName: props.branch.repoFullName,
				branch: props.branch.branch,
				number,
				mutation,
			}),
	}).pipe(Command.map((ok) => DetailMessage.SettledMutation({ ok, failure })))

const runMutation = ($: DetailUpdate, mutation: Mutation, failure: string) =>
	canRunAction($.model.action)
		? $.evolve({ action: startedAction }).run(
				mutatePullRequest($.props, detailOf($.model, $.props).pr.number, mutation, failure),
			)
		: $.model

const runAsk = ($: DetailUpdate, text: string, request: string) =>
	canRunAction($.model.agent)
		? $.evolve({ agent: startedAction }).run(
				askAgent(
					{
						sessionId: $.props.sessionId,
						text: () => text,
						running: runningOf($.model.session),
						toast: askToast(request),
					},
					DetailMessage.SettledAsk,
				),
			)
		: $.model

const reviewsText = (reviews: ReadonlyArray<{ login?: string | null; body: string }>): string =>
	reviews.map((review) => `${review.login ?? 'A reviewer'}: ${review.body}`).join('\n\n')

const CheckLine = <Msg>(h: Html.H<Msg>, check: CheckRowType) => {
	const failed = check.conclusion !== null
	return h.div
		.key(check.id)
		.class('pr-check')
		.children(
			failed ? Icon(h, 'X', X, { class: 'i sm del' }) : Icon(h, 'Circle', Circle, { class: 'i sm muted' }),
			h.span.class('t').children(check.name),
			check.detailsUrl
				? h.a
						.class('muted')
						.attrs({
							href: check.detailsUrl,
							target: '_blank',
							rel: 'noreferrer',
							'aria-label': `Open ${check.name}`,
						})
						.children(Icon(h, 'ArrowUpRight', ArrowUpRight, { class: 'i sm' }))
				: null,
		)
}

/**
 * A PR's checks, reviews and merge controls. The fix-it buttons ask the agent in `sessionId`, if there is one. A
 * toast to show comes back as `RequestedToast`.
 *   PullRequestDetail(h, { props: { taskId, sessionId, branch, pullRequest }, onEmit: { RequestedToast: ... } })
 */
export const PullRequestDetail = Html.component({
	name: 'PullRequestDetail',
	props: DetailProps,
	model: DetailModel,
	message: DetailMessage,
	events: PullRequestDetailEvents,
	restore: false,
}).make({
	init: () => ({
		prStatus: INITIAL_PR_STATUS,
		session: noLiveQueryRead(),
		gitPrefs: readGitPrefs(),
		action: idleAction,
		agent: idleAction,
	}),
	update: {
		ChangedPrStatus: ($, { prStatus }) => $.evolve({ prStatus }),
		ChangedSession: ($, { read }) => $.evolve({ session: read }),
		ChangedGitPrefs: ($, { prefs }) => $.evolve({ gitPrefs: prefs }),
		RequestedToastCopy: ($, { text }) => $.emit(PullRequestDetailEvents.RequestedToast({ text })),
		ClickedFixChecks: ($) => {
			const { checks } = detailOf($.model, $.props)
			return runAsk(
				$,
				`These checks failed on the pull request: ${checks.failed.map((check) => check.name).join(', ')}. Look at the failures, fix them and push.`,
				'Fix the checks',
			)
		},
		ClickedAddressReview: ($) => {
			const { reviews } = detailOf($.model, $.props)
			return runAsk(
				$,
				`Address the review on the pull request:\n\n${reviewsText(reviews)}\n\nThen push.`,
				'Address the review',
			)
		},
		ClickedMarkReady: ($) =>
			runMutation(
				$,
				{ type: 'ready_for_review' },
				'Could not mark the PR ready. Try again or open it on GitHub.',
			),
		ClickedMerge: ($) => {
			const { pr, method } = detailOf($.model, $.props)
			return runMutation(
				$,
				{ type: 'merge', method, expectedHeadSha: pr.headSha },
				'Could not merge the PR. The branch may have moved. Check it on GitHub.',
			)
		},
		ClickedUpdateBranch: ($) => {
			const { pr } = detailOf($.model, $.props)
			return runMutation(
				$,
				{ type: 'update_branch', expectedHeadSha: pr.headSha },
				'Could not update the branch. Try again or update it on GitHub.',
			)
		},
		ClickedResolveConflicts: ($) => {
			const { pr } = detailOf($.model, $.props)
			return runAsk(
				$,
				`Merge ${pr.baseRef} into this branch, resolve the conflicts and push.`,
				'Resolve the conflicts',
			)
		},
		SettledMutation: ($, { ok, failure }) => {
			const next = $.evolve({ action: settledAction('toast', ok, failure) })
			return ok ? next : next.emit(PullRequestDetailEvents.RequestedToast({ text: failure }))
		},
		SettledAsk: ($, { ok, toast }) =>
			$.evolve({ agent: settledAction('toast', ok, toast) }).emit(
				PullRequestDetailEvents.RequestedToast({ text: toast }),
			),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'pr-status',
			[
				prStatusStreamKey({
					scope: { taskId: props.taskId },
					repoFullName: props.branch.repoFullName,
					branch: props.branch.branch,
				}),
			],
			([key]) =>
				prStatusStreamOfKey(key).pipe(Stream.map((prStatus) => DetailMessage.ChangedPrStatus({ prStatus }))),
		),
		Subscription.make('session', [props.sessionId], ([sessionId]) =>
			sessionStream(sessionId).pipe(Stream.map((read) => DetailMessage.ChangedSession({ read }))),
		),
		Subscription.make(
			'git-prefs',
			gitPrefsStream().pipe(Stream.map((prefs) => DetailMessage.ChangedGitPrefs({ prefs }))),
		),
	],
	view: (h, model) => {
		const { branch } = h.props
		const { pr, checks, merge, open, reviews, method, busy } = detailOf(model, h.props)
		const methodLabel = MERGE_LABELS[method]
		const state = prStateLabel(pr.state, pr.isDraft)
		const review = reviewSummary(pr.reviewDecision)
		const mergeTitle = (() => {
			if (merge?.mergeStateStatus === 'DIRTY') {
				return 'The branch has conflicts'
			}
			if (merge?.mergeStateStatus === 'BLOCKED') {
				return 'Required checks or reviews are missing'
			}
			return undefined
		})()
		return h.div.class('pr').children(
			h.div.class('pr-top').children(
				h.span
					.class(`pr-state ${pr.state}${pr.isDraft ? ' draft' : ''}`)
					.children(
						pr.state === 'merged'
							? Icon(h, 'GitMerge', GitMerge, { class: 'i sm' })
							: Icon(h, 'GitPullRequest', GitPullRequest, { class: 'i sm' }),
						state,
					),
				h.a
					.class('muted')
					.attrs({ href: pr.url, target: '_blank', rel: 'noreferrer' })
					.children(
						`${branch.repoFullName} #${pr.number}`,
						Icon(h, 'ArrowUpRight', ArrowUpRight, { class: 'i sm' }),
					),
				CopyButton(h, {
					props: { className: 'iconbtn pr-copy', label: 'Copy pull request link', text: () => pr.url },
					onEmit: { RequestedToast: ({ text }) => DetailMessage.RequestedToastCopy({ text }) },
				}),
			),
			h.h2.class('pr-title').children(pr.title),
			h.div.class('pr-branch').children(h.code.children(pr.baseRef), ' ← ', h.code.children(pr.headRef)),
			h.div
				.class('pr-sec')
				.children(
					h.div.class('pr-k').children('Checks'),
					checks.total === 0
						? h.div
								.class('muted')
								.children(
									model.prStatus.status === 'hydrating'
										? 'Loading…'
										: 'No checks on the latest commit',
								)
						: [
								h.div
									.class('pr-sum')
									.children(
										checks.failed.length
											? h.span.class('del').children(`${checks.failed.length} failing`)
											: null,
										checks.running.length
											? h.span.children(`${checks.running.length} running`)
											: null,
										checks.passed.length
											? h.span.class('add').children(`${checks.passed.length} passing`)
											: null,
									),
								...[...checks.failed, ...checks.running].map((check) => CheckLine(h, check)),
								checks.failed.length > 0 && open
									? h.button
											.attrs({ type: 'button' })
											.class('btn')
											.disabled(busy)
											.on('click', DetailMessage.ClickedFixChecks())
											.children('Ask the agent to fix them')
									: null,
							],
				),
			h.div.class('pr-sec').children(
				h.div.class('pr-k').children('Reviews'),
				h.div
					.class(review.tone)
					.children(
						review.label,
						pr.unresolvedThreadCount
							? h.span.class('muted').children(` · ${pr.unresolvedThreadCount} open threads`)
							: null,
					),
				...reviews.map((item, index) =>
					h.blockquote
						.key(String(index))
						.class('pr-review')
						.children(h.b.children(item.login ?? 'A reviewer'), ' ', item.body),
				),
				reviews.length > 0 && open
					? h.button
							.attrs({ type: 'button' })
							.class('btn')
							.disabled(busy)
							.on('click', DetailMessage.ClickedAddressReview())
							.children('Ask the agent to address it')
					: null,
			),
			open
				? h.div.class('pr-merge').children(
						pr.isDraft
							? h.button
									.attrs({ type: 'button' })
									.class('btn primary')
									.disabled(busy)
									.on('click', DetailMessage.ClickedMarkReady())
									.children('Mark ready for review')
							: h.button
									.attrs({ type: 'button', title: mergeTitle })
									.class('btn primary')
									.disabled(
										busy ||
											merge?.mergeStateStatus === 'DIRTY' ||
											merge?.mergeStateStatus === 'BLOCKED',
									)
									.on('click', DetailMessage.ClickedMerge())
									.children(Icon(h, 'GitMerge', GitMerge, { class: 'i sm' }), methodLabel),
						merge?.mergeStateStatus === 'BEHIND' && merge.viewerCanUpdateBranch
							? h.button
									.attrs({ type: 'button' })
									.class('btn')
									.disabled(busy)
									.on('click', DetailMessage.ClickedUpdateBranch())
									.children('Update branch')
							: null,
						merge?.mergeStateStatus === 'DIRTY'
							? h.button
									.attrs({ type: 'button' })
									.class('btn')
									.disabled(busy)
									.on('click', DetailMessage.ClickedResolveConflicts())
									.children('Ask the agent to resolve conflicts')
							: null,
					)
				: null,
		)
	},
})

// -- The panel -------------------------------------------------------------------------------------------------------

export const PullRequestPanelEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

const PanelMessage = UiSchema.TaggedEnum({
	ChangedPullRequest: { pullRequest: opaque<TaskPullRequest>() },
	ClickedRetry: {},
	RequestedToastNoPullRequest: { text: Schema.String },
	RequestedToastPullRequestDetail: { text: Schema.String },
})

/**
 * The task's pull request: its checks, reviews and merge controls, or why there is none. A toast to show comes back as
 * `RequestedToast`.
 *   PullRequestPanel(h, { props: { taskId, sessionId }, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const PullRequestPanel = Html.component({
	name: 'PullRequestPanel',
	props: Schema.Struct({ taskId: Schema.String, sessionId: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({ pullRequest: opaque<TaskPullRequest>() }),
	message: PanelMessage,
	events: PullRequestPanelEvents,
	restore: false,
}).make({
	init: () => ({ pullRequest: { branch: null, isLoading: true, failed: false, retrying: false } }),
	update: {
		ChangedPullRequest: ($, { pullRequest }) => $.evolve({ pullRequest }),
		ClickedRetry: ($) => $.run(RetryPullRequest.make({ taskId: $.props.taskId })),
		RequestedToastNoPullRequest: ($, { text }) => $.emit(PullRequestPanelEvents.RequestedToast({ text })),
		RequestedToastPullRequestDetail: ($, { text }) => $.emit(PullRequestPanelEvents.RequestedToast({ text })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('task-pull-request', [props.taskId], ([taskId]) =>
			taskPullRequestStream(taskId).pipe(
				Stream.map((pullRequest) => PanelMessage.ChangedPullRequest({ pullRequest })),
			),
		),
	],
	view: (h, model) => {
		const { taskId, sessionId } = h.props
		const { branch, isLoading, failed, retrying } = model.pullRequest
		if (isLoading) {
			return h.div.class('boot-mark')
		}
		if (failed) {
			return h.div
				.class('pr-empty')
				.attrs({ role: 'alert' })
				.children(
					Icon(h, 'GitPullRequest', GitPullRequest, { class: 'i', strokeWidth: 1.4 }),
					h.b.children('Could not load the pull request'),
					h.div
						.class('d')
						.children(
							"GitHub didn't answer for this task. Its PR, checks and reviews show here once it does.",
						),
					h.button
						.attrs({ type: 'button' })
						.class('btn')
						.disabled(retrying)
						.on('click', PanelMessage.ClickedRetry())
						.children(retrying ? 'Trying again…' : 'Try again'),
				)
		}
		if (!branch?.pullRequest) {
			return NoPullRequest(h, {
				props: { branch, sessionId },
				onEmit: { RequestedToast: ({ text }) => PanelMessage.RequestedToastNoPullRequest({ text }) },
			})
		}
		return PullRequestDetail(h, {
			props: { taskId, sessionId, branch, pullRequest: branch.pullRequest },
			onEmit: { RequestedToast: ({ text }) => PanelMessage.RequestedToastPullRequestDetail({ text }) },
		})
	},
})
