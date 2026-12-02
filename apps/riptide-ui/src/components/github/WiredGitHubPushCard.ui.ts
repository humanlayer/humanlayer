import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { GitHubPushCardState } from '@humanlayer/ui/components/conversation-stream'
import { GitHubPushCard } from '@humanlayer/ui/components/conversation-stream/github-push-card.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { type GitHubPanelAttention, useGitHubPanelStore } from '@/hooks/stores/githubPanelStore.ui'
import { useGitHubPushCardStore } from '@/hooks/stores/githubPushCardStore'
import { connectIntegration } from '@/hooks/useConnectIntegrationAction.ui'

import { pullRequestScopeKey } from './pull-request-branch'
import { isGitPushToolCall, type PushDetectionEvent } from './push-detection'
import { gitHubPushCardStateStream } from './useGitHubPushCardState.ui'

// What the card reads of the session detail's artifact panel and of the task diff review (the React hooks' contexts).
export type PushCardArtifactPanel = Pick<
	SessionDetailContextValue['artifactPanel'],
	'handleSidebarTabChange' | 'expandSidebar'
>
export type PushCardDiffReview = Pick<TaskDiffReviewModel, 'closeSidebar'>

const WiredGitHubPushCardMessage = UiSchema.TaggedEnum({
	ChangedPushCardState: { state: opaque<GitHubPushCardState | null>() },
	ClickedConnect: {},
	ClickedLater: {},
	ClickedOpenGitHubTab: {},
})

// `void connect('github')`.
const ConnectGitHub = Command.make('app/github/ConnectGitHubFromPushCard', {}, () =>
	connectIntegration('github').pipe(Effect.as(Component.noop)),
)

// `dismiss(sessionId)`.
const DismissPushCard = Command.make(
	'app/github/DismissPushCard',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.sync(() => useGitHubPushCardStore.getState().dismiss(sessionId)).pipe(Effect.as(Component.noop)),
)

// The card's own `openGitHubTab`: the notice is followed, so it ends there and then, and the tab opens.
const OpenGitHubTab = Command.make(
	'app/github/OpenGitHubTabFromPushCard',
	{
		args: {
			sessionId: Schema.String,
			toolCallId: Schema.String,
			artifactPanel: opaque<PushCardArtifactPanel>(),
			taskDiffReview: opaque<PushCardDiffReview | null>(),
		},
	},
	({ sessionId, toolCallId, artifactPanel, taskDiffReview }) =>
		Effect.sync(() => {
			useGitHubPushCardStore.getState().take(toolCallId)
			useGitHubPanelStore.getState().clearAttention(pullRequestScopeKey({ sessionId }))
			taskDiffReview?.closeSidebar()
			artifactPanel.handleSidebarTabChange('github')
			artifactPanel.expandSidebar()
		}).pipe(Effect.as(Component.noop)),
)

export const WiredGitHubPushCardProps = Schema.Struct({
	sessionId: Schema.String,
	/** The push tool call the card sits under; Later and the GitHub tab are remembered per push. */
	toolCallId: Schema.String,
	// `useSessionDetail().artifactPanel` and `useOptionalSessionDiff()`, read by the caller from the contexts of the session page.
	artifactPanel: opaque<PushCardArtifactPanel>(),
	taskDiffReview: opaque<PushCardDiffReview | null>(),
})

// The card under a push: nothing until GitHub's status and the session's branches say what it should say.
// Draw it as `WiredGitHubPushCard(h, { props: { sessionId, toolCallId, artifactPanel, taskDiffReview } })`.
export const WiredGitHubPushCard = Html.component({
	name: 'WiredGitHubPushCard',
	props: WiredGitHubPushCardProps,
	model: Schema.Struct({ state: opaque<GitHubPushCardState | null>() }),
	message: WiredGitHubPushCardMessage,
	restore: false,
}).make({
	init: () => ({ state: null }),
	update: {
		ChangedPushCardState: ($, { state }) => $.evolve({ state }),
		ClickedConnect: ($) => $.run(ConnectGitHub.make({})),
		ClickedLater: ($) => $.run(DismissPushCard.make({ sessionId: $.props.sessionId })),
		ClickedOpenGitHubTab: ($) =>
			$.run(
				OpenGitHubTab.make({
					sessionId: $.props.sessionId,
					toolCallId: $.props.toolCallId,
					artifactPanel: $.props.artifactPanel,
					taskDiffReview: $.props.taskDiffReview,
				}),
			),
	},
	subscriptions: ({ props }) => [
		Subscription.make('push-card-state', [props.sessionId, props.toolCallId], ([sessionId, toolCallId]) =>
			gitHubPushCardStateStream({ sessionId, toolCallId }).pipe(
				Stream.map((state) => WiredGitHubPushCardMessage.ChangedPushCardState({ state })),
			),
		),
	],
	view: (h, model) =>
		model.state === null
			? h.text('')
			: GitHubPushCard(h, {
					state: model.state,
					onConnect: WiredGitHubPushCardMessage.ClickedConnect(),
					onLater: WiredGitHubPushCardMessage.ClickedLater(),
					onOpenGitHubTab: WiredGitHubPushCardMessage.ClickedOpenGitHubTab(),
				}),
})

/**
 * The stream's seat for the card: an event that is not the push it belongs under renders nothing.
 * Draw it as `WiredGitHubPushCardForEvent(h, { sessionId, event, show, artifactPanel, taskDiffReview })`.
 */
export const WiredGitHubPushCardForEvent = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly sessionId: string
		readonly event: PushDetectionEvent & { readonly toolId?: string | undefined }
		readonly show: boolean
		readonly artifactPanel: PushCardArtifactPanel
		readonly taskDiffReview: PushCardDiffReview | null
	},
) => {
	const { sessionId, event, show, artifactPanel, taskDiffReview } = input
	if (!show || !event.toolId || !isGitPushToolCall(event)) {
		return h.text('')
	}
	return WiredGitHubPushCard(h, {
		key: event.toolId,
		props: { sessionId, toolCallId: event.toolId, artifactPanel, taskDiffReview },
	})
}

/**
 * Leaving the session ends the pull request notice, but StrictMode unmounts and remounts every
 * effect once in development, so the end waits a tick and the remount cancels it.
 */
const endingNotices = new Map<string, ReturnType<typeof setTimeout>>()

const cancelEndOfNotice = (toolCallId: string) => {
	clearTimeout(endingNotices.get(toolCallId))
	endingNotices.delete(toolCallId)
}

const endNoticeAfterThisCommit = (toolCallId: string) => {
	endingNotices.set(
		toolCallId,
		setTimeout(() => {
			endingNotices.delete(toolCallId)
			useGitHubPushCardStore.getState().markSeen(toolCallId)
		}),
	)
}

// `useReportGitHubPanelAttention`'s effect: the dot on the tab, held for as long as the card says something.
const attentionStream = (scopeKey: string, attention: GitHubPanelAttention) =>
	heldStream({
		hold: () => {
			useGitHubPanelStore.getState().setAttention(scopeKey, attention)
			return () => useGitHubPanelStore.getState().clearAttention(scopeKey)
		},
	})

// The effect of a pull request notice that is showing: cancel the end of its notice, and end it when it stops.
const noticeStream = (toolCallId: string) =>
	heldStream({
		hold: () => {
			cancelEndOfNotice(toolCallId)
			return () => endNoticeAfterThisCommit(toolCallId)
		},
	})

// The effect of a pull request notice that is followed to the GitHub tab: it ends there and then.
const followedStream = (toolCallId: string) =>
	heldStream({
		hold: () => {
			useGitHubPushCardStore.getState().take(toolCallId)
			return () => undefined
		},
	})

const attentionOf = (state: GitHubPushCardState | null): GitHubPanelAttention | null => {
	if (state === null) {
		return null
	}
	return state.kind === 'not_connected' ? 'warning' : 'accent'
}

const WiredGitHubPushAttentionMessage = UiSchema.TaggedEnum({
	ChangedPushCardState: { state: opaque<GitHubPushCardState | null>() },
})

export const WiredGitHubPushAttentionProps = Schema.Struct({
	sessionId: Schema.String,
	toolCallId: Schema.String,
	// `artifactPanel.sidebarTab` and `artifactPanel.isSidebarCollapsed`: whether the GitHub tab is on screen.
	sidebarTab: Schema.String,
	isSidebarCollapsed: Schema.Boolean,
})

/**
 * Mounted outside the virtualized stream, where scrolling the push row away cannot unmount it. It draws nothing: it
 * reports the dot on the GitHub tab, and ends the pull request notice when the reader leaves or follows it.
 * Draw it as `WiredGitHubPushAttention(h, { props: { sessionId, toolCallId, sidebarTab, isSidebarCollapsed } })`.
 */
export const WiredGitHubPushAttention = Html.component({
	name: 'WiredGitHubPushAttention',
	props: WiredGitHubPushAttentionProps,
	model: Schema.Struct({ state: opaque<GitHubPushCardState | null>() }),
	message: WiredGitHubPushAttentionMessage,
	restore: false,
}).make({
	init: () => ({ state: null }),
	update: {
		ChangedPushCardState: ($, { state }) => $.evolve({ state }),
	},
	subscriptions: ({ props, model }) => {
		const attention = attentionOf(model.state)
		const pullRequestNoticeShowing = model.state?.kind === 'pull_request'
		const pullRequestNoticeFollowed =
			pullRequestNoticeShowing && props.sidebarTab === 'github' && !props.isSidebarCollapsed
		return [
			Subscription.make('push-card-state', [props.sessionId, props.toolCallId], ([sessionId, toolCallId]) =>
				gitHubPushCardStateStream({ sessionId, toolCallId }).pipe(
					Stream.map((state) => WiredGitHubPushAttentionMessage.ChangedPushCardState({ state })),
				),
			),
			attention !== null &&
				Subscription.make('attention', [props.sessionId, attention], ([sessionId, kind]) =>
					attentionStream(pullRequestScopeKey({ sessionId }), kind),
				),
			pullRequestNoticeShowing &&
				Subscription.make('notice', [props.toolCallId], ([toolCallId]) => noticeStream(toolCallId)),
			pullRequestNoticeFollowed &&
				Subscription.make('followed', [props.toolCallId], ([toolCallId]) => followedStream(toolCallId)),
		]
	},
	view: (h) => h.text(''),
})
