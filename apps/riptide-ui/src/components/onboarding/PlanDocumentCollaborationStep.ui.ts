import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { RecentPlanDocumentsState } from '@/hooks/live-queries/useRecentPlanDocuments.ui'
import { recentPlanDocumentsStream } from '@/hooks/live-queries/useRecentPlanDocuments.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'

import { RecentPlanDocumentRow } from './RecentPlanDocumentRow.ui'

export const PlanDocumentCollaborationStepProps = Schema.Struct({ expanded: Schema.Boolean })

export const PlanDocumentCollaborationStepEvents = UiSchema.TaggedEnum({ RequestedCreateRpiTask: {} })

const PlanDocumentCollaborationStepMessage = UiSchema.TaggedEnum({
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedRecentPlanDocuments: { state: opaque<RecentPlanDocumentsState>() },
	ClickedRetry: {},
	ClickedCreateRpiTask: {},
})

// What `useUserInfo()` returns before its query has answered.
const NO_USER: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

// The `retry` of the error state: `artifactsMetadataCollection.utils.refetch()`.
const RetryRecentPlanDocuments = Command.make(
	'app/onboarding/RetryRecentPlanDocuments',
	{ args: { retry: opaque<() => void>() } },
	({ retry }) =>
		Effect.sync(() => {
			retry()
			return Component.noop
		}),
)

/**
 * The collaboration step of the onboarding checklist: the three most recent plan documents of the user, each with a share button.
 * Draw it as `PlanDocumentCollaborationStep(h, { props: { expanded }, onEmit: { RequestedCreateRpiTask: () => msg } })`.
 */
export const PlanDocumentCollaborationStep = Html.component({
	name: 'PlanDocumentCollaborationStep',
	props: PlanDocumentCollaborationStepProps,
	model: Schema.Struct({
		user: opaque<UserInfoState>(),
		state: opaque<RecentPlanDocumentsState>(),
	}),
	message: PlanDocumentCollaborationStepMessage,
	events: PlanDocumentCollaborationStepEvents,
	restore: false,
}).make({
	init: () => ({ user: NO_USER, state: RecentPlanDocumentsState.Disabled() }),
	update: {
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedRecentPlanDocuments: ($, { state }) => $.evolve({ state }),
		ClickedRetry: ($) =>
			RecentPlanDocumentsState.$match($.model.state, {
				Disabled: () => $.model,
				Loading: () => $.model,
				Ready: () => $.model,
				Error: ({ retry }) => $.run(RetryRecentPlanDocuments.make({ retry })),
			}),
		ClickedCreateRpiTask: ($) => $.emit(PlanDocumentCollaborationStepEvents.RequestedCreateRpiTask()),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((user) => PlanDocumentCollaborationStepMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make(
			'recent-plan-documents',
			[props.expanded, model.user.userId ?? null, model.user.dbOrganizationId ?? null],
			([expanded, userId, organizationId]) =>
				recentPlanDocumentsStream({ expanded, userId, organizationId }).pipe(
					Stream.map((state) => PlanDocumentCollaborationStepMessage.ChangedRecentPlanDocuments({ state })),
				),
		),
	],
	view: (h, model) => {
		const { userId } = model.user
		return h.div.class('space-y-4').children(
			h.p.children(
				h.strong
					.class('font-medium text-foreground')
					.children('Invite a teammate to comment while the direction is still easy to improve.'),
				' ',
				'Choose one of your recent plan documents to share.',
			),
			h.div
				.class('grid gap-2 sm:grid-cols-2')
				.children(
					h.div
						.class('border p-3')
						.children(
							h.div
								.class('text-xs font-semibold uppercase tracking-wide text-accent')
								.children('Cloud link · collaborate'),
							h.p
								.class('mt-1 text-xs leading-5')
								.children('Teammates sign in, request access if needed, and can comment.'),
						),
					h.div
						.class('border p-3')
						.children(
							h.div
								.class('text-xs font-semibold uppercase tracking-wide text-[var(--terminal-warning)]')
								.children('Public link · view only'),
							h.p
								.class('mt-1 text-xs leading-5')
								.children('Anyone with the link can read, but public viewers cannot comment.'),
						),
				),
			RecentPlanDocumentsState.$match(model.state, {
				Disabled: () => null,
				Loading: () => h.p.attr('role', 'status').children('Loading recent plan documents…'),
				Error: () =>
					h.div
						.class('flex items-center justify-between gap-3 border border-destructive/50 p-3')
						.children(
							h.span.children('Could not load recent plan documents.'),
							Button(h, { size: 'sm', variant: 'outline' })
								.on('click', PlanDocumentCollaborationStepMessage.ClickedRetry())
								.children('Retry'),
						),
				Ready: ({ documents }) =>
					documents.length === 0 || !userId
						? h.div
								.class('space-y-3 border-t pt-3')
								.children(
									h.p.children(
										'Start an RPI workflow to create a plan document you can share for feedback.',
									),
									Button(h)
										.on('click', PlanDocumentCollaborationStepMessage.ClickedCreateRpiTask())
										.children('Create an RPI workflow task'),
								)
						: h.div.children(
								h.div
									.class('text-[11px] font-semibold uppercase tracking-[0.13em] text-accent')
									.children('Recent plan documents'),
								documents.map((document) =>
									RecentPlanDocumentRow(h, { key: document.id, props: { document } }),
								),
							),
			}),
		)
	},
})
