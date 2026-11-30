import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Card, CardContent } from '@humanlayer/ui/components/card.ui'
import { LoadingStatusBar } from '@humanlayer/ui/components/loading-status-bar.ui'
import { DEFAULT_VERBS, PLAIN_VERBS } from '@humanlayer/ui/components/omni-spinner'
import { OmniSpinner } from '@humanlayer/ui/components/omni-spinner.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Schema, Stream } from 'effect'

import { WiredConversationStream } from '@/components/conversation-stream/WiredConversationStream.ui'
import type { PushCardDiffReview } from '@/components/github/WiredGitHubPushCard.ui'
import { PendingApprovalIndicator } from '@/components/PendingApprovalIndicator.ui'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider'
import { SessionNextStepIndicator } from '@/components/session-detail/SessionNextStepIndicator.ui'
import { SessionInfoBar } from '@/components/SessionInfoBar.ui'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

export const SessionConversationPanelProps = Schema.Struct({
	// `useSessionDetail()` and `useOptionalSessionDiff()`, read by the React adapter from the session page's providers.
	sessionDetail: opaque<SessionDetailContextValue>(),
	taskDiffReview: opaque<PushCardDiffReview | null>(),
})

export const SessionConversationPanelEvents = UiSchema.TaggedEnum({
	// `useSessionUiStore((state) => state.toggleTaskTerminal)`: that store belongs to the session detail provider.
	RequestedToggleTerminal: {},
	// `nextStep.handleScrollToPendingApproval()`.
	RequestedScrollToPendingApproval: {},
	// `nextStep.handleScrollToNextStep()`.
	RequestedScrollToNextStep: {},
})

const SessionConversationPanelMessage = UiSchema.TaggedEnum({
	ChangedThinkingVerbsDisabled: { disabled: Schema.Boolean },
	ChangedMainAreaFocused: { isMainAreaFocused: Schema.Boolean },
	ClickedPendingApproval: {},
	ClickedNextStep: {},
	ToggledTerminal: {},
})
const Msg = SessionConversationPanelMessage

/**
 * The conversation card on the session detail page: info bar, the virtualized conversation stream (or syncing
 * placeholder), the floating pending-approval and next-step indicators, and the running status bar.
 *
 * Draw it as `SessionConversationPanel(h, { props: { sessionDetail, taskDiffReview }, onEmit: {...} })`. Its three
 * events stand for the session page's callbacks: toggle the terminal, scroll to the oldest pending approval, and
 * scroll to the next-step row.
 */
export const SessionConversationPanel = Html.component({
	name: 'SessionConversationPanel',
	props: SessionConversationPanelProps,
	model: Schema.Struct({
		thinkingVerbsDisabled: Schema.Boolean,
		// Same rule as SessionInfoBar: the bar only lights up while the main (conversation) area owns keyboard focus.
		isMainAreaFocused: Schema.Boolean,
	}),
	message: SessionConversationPanelMessage,
	events: SessionConversationPanelEvents,
}).make({
	init: () => ({
		thinkingVerbsDisabled: useSettingsStore.getState().thinkingVerbsDisabled,
		isMainAreaFocused: useFocusStore.getState().focusedArea === FOCUSED_AREAS.MAIN,
	}),
	update: {
		ChangedThinkingVerbsDisabled: ($, { disabled }) => $.evolve({ thinkingVerbsDisabled: disabled }),
		ChangedMainAreaFocused: ($, { isMainAreaFocused }) => $.evolve({ isMainAreaFocused }),
		ClickedPendingApproval: ($) => $.emit(SessionConversationPanelEvents.RequestedScrollToPendingApproval()),
		ClickedNextStep: ($) => $.emit(SessionConversationPanelEvents.RequestedScrollToNextStep()),
		ToggledTerminal: ($) => $.emit(SessionConversationPanelEvents.RequestedToggleTerminal()),
	},
	subscriptions: () => [
		Subscription.make(
			'thinking-verbs-disabled',
			zustandStream(useSettingsStore, (state) => state.thinkingVerbsDisabled).pipe(
				Stream.map((disabled) => Msg.ChangedThinkingVerbsDisabled({ disabled })),
			),
		),
		Subscription.make(
			'main-area-focused',
			zustandStream(useFocusStore, (state) => state.focusedArea === FOCUSED_AREAS.MAIN).pipe(
				Stream.map((isMainAreaFocused) => Msg.ChangedMainAreaFocused({ isMainAreaFocused })),
			),
		),
	],
	view: (h, model) => {
		const { sessionDetail, taskDiffReview } = h.props
		const { session, conversation, isRunning, autoAdvance, nextStep, virtualizerRef, scrollContainerRef } =
			sessionDetail

		const stream =
			conversation.events.length === 0
				? h.div
						.class('flex flex-col items-center justify-center h-full gap-3')
						.children(
							SyncGridAnimation(h, { variant: 'snake', size: 'lg', speed: 120, class: 'text-accent' }),
							h.p.class('text-sm text-muted-foreground').children('Syncing…'),
						)
				: WiredConversationStream(h, { props: { sessionDetail, taskDiffReview } })

		return Card(h, {
			class: `Conversation-Card flex-1 min-h-0 min-w-0 relative ${isRunning ? 'pb-8' : ''} flex flex-col gap-0! border-0 bg-transparent`,
		}).children(
			SessionInfoBar(h, {
				props: {
					taskId: session.task_id,
					workingDirectory: session.working_directory,
					labels: session.labels,
					canManageSession: sessionDetail.canManageSession,
					canSendPrompt: sessionDetail.canSendPrompt,
					isColocated: sessionDetail.host.isColocated,
				},
				onEmit: { RequestedToggleTerminal: () => Msg.ToggledTerminal() },
			}),
			CardContent(h, { class: 'px-0 flex flex-col flex-1 grow min-h-0 h-auto' }).children(stream),
			PendingApprovalIndicator(h, {
				props: {
					pendingCount: conversation.pendingApprovalEventIds.length,
					needsApproval: session.status === 'needs_approval',
					oldestInViewport: nextStep.oldestPendingApprovalInViewport,
				},
				onEmit: { Clicked: () => Msg.ClickedPendingApproval() },
			}),
			SessionNextStepIndicator(h, {
				sessionStatus: session.status,
				isRunning,
				nextStepEventIds: conversation.nextStepEventIds,
				mostRecentNextStepLabel: conversation.mostRecentNextStepLabel,
				isAutoAdvanceEnabled: autoAdvance.isAutoAdvanceEnabled,
				autoAdvanceNextStepName: autoAdvance.autoAdvanceConfig.nextStepName ?? undefined,
				siblingSessionId: nextStep.siblingSessionId,
				dismissedNextStepEventId: nextStep.dismissedNextStepEventId,
				virtualizerRef,
				scrollContainerRef,
				onScrollToNextStep: Msg.ClickedNextStep(),
			}),
			isRunning &&
				LoadingStatusBar(h, { class: model.isMainAreaFocused ? undefined : 'bg-transparent' }).children(
					OmniSpinner(h, {
						props: {
							verbs: model.thinkingVerbsDisabled ? PLAIN_VERBS : DEFAULT_VERBS,
							label: session.is_compacting ? 'Compacting…' : undefined,
						},
					}),
				),
		)
	},
})
