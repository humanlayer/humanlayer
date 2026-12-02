import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { ApiBridge, AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { draftTasksStream } from '@/hooks/live-queries/useDraftTasks.ui'
import { buildTaskActions } from '@/hooks/useTaskActions'
import {
	importLauncherV3Draft,
	recoveryFromDraft,
	type LauncherV3DraftPersistence,
} from '@/modules/launcher-v3/launcher-v3-drafts'
import {
	createLauncherV3DefaultValues,
	isLauncherV3Touched,
	launcherV3DraftIsMeaningful,
	toPersistedLauncherV3Draft,
	type LauncherV3FormValues,
} from '@/modules/launcher-v3/launcher-v3-form'
import { formatTimestamp } from '@/utils/formatting'

import { LauncherV3Status } from '../LauncherV3View.ui'
import { LauncherRecentDrafts } from './LauncherRecentDrafts.ui'
import type { LauncherV3DraftController } from './useLauncherV3DraftController.ui'

type TaskDraftRows = Stream.Success<ReturnType<typeof draftTasksStream>>

export type DraftRow = TaskDraftRows[number] & {
	slug?: string | null
	default_working_directory?: string | null
}

export function displayText(draft: DraftRow): string {
	const name = draft.name.trim()
	if (name && name !== UNTITLED_DRAFT_NAME) {
		return name
	}
	return draft.ticket_description?.trim() || 'Untitled draft'
}

export const RECOVERY_DEBOUNCE_MS = 350
export const UNTITLED_DRAFT_NAME = 'Untitled Draft'
export const UPLOAD_BOUND_DRAFT_IDENTITY_ERROR =
	'Could not save this draft because its attachment identity is no longer available.'

export function createNavigationDecisionLatch() {
	let pending: Promise<boolean> | null = null
	return {
		run(decide: () => Promise<boolean>): Promise<boolean> {
			if (pending) return pending
			pending = decide()
			const clear = () => {
				pending = null
			}
			void pending.then(clear, clear)
			return pending
		},
	}
}
type PersistedDraft = ReturnType<typeof toPersistedLauncherV3Draft>

// What the saves read when they start: the form values as `getValues()` returned them, the current owner of the drafts
// and whether the "backup unavailable" warning was already shown.
interface SaveInput {
	readonly values: LauncherV3FormValues
	readonly disabled: boolean
	readonly userId: string | null
	readonly controller: LauncherV3DraftController
	readonly warned: boolean
}

interface SaveOutcome {
	readonly saved: boolean
	readonly warned: boolean
}

// `values` is `useWatch({ control })`: the form as it is now (the React `getValues()` is read from it too), `baseline` the
// form's initial values, and `draftController` the one the form's launch owns. A restore goes out as `RequestedResetForm`
// and the form takes `reset(values)`.
export const LauncherRecentDraftsWiredProps = Schema.Struct({
	values: opaque<LauncherV3FormValues>(),
	baseline: opaque<LauncherV3FormValues>(),
	disabled: Schema.optional(Schema.Boolean),
	draftController: opaque<LauncherV3DraftController>(),
})

type Props = typeof LauncherRecentDraftsWiredProps.Type

export const LauncherRecentDraftsWiredModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	draftTasks: opaque<TaskDraftRows>(),
	activeBaseline: opaque<LauncherV3FormValues>(),
	hasRestored: Schema.Boolean,
	// The warning toast is shown once.
	recoveryWarningShown: Schema.Boolean,
	saving: Schema.Boolean,
})

type Model = typeof LauncherRecentDraftsWiredModel.Type

export const LauncherRecentDraftsWiredMessage = UiSchema.TaggedEnum({
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedDraftTasks: { drafts: opaque<TaskDraftRows>() },
	// The router asks whether a navigation may leave: `decide(true)` blocks it.
	RequestedNavigationDecision: { decide: opaque<(blocked: boolean) => void>() },
	WaitedRecoveryDebounce: {},
	CompletedRestoreRecovery: { restored: opaque<LauncherV3FormValues>() },
	CompletedWriteRecovery: { warned: Schema.Boolean },
	CompletedSaveBeforeNavigation: { warned: Schema.Boolean },
	CompletedSaveBeforeRestore: { warned: Schema.Boolean, restored: Schema.NullOr(opaque<LauncherV3FormValues>()) },
	ClickedRestoreDraft: { id: Schema.String },
	ClickedArchiveDraft: { id: Schema.String },
	ClickedViewAllDrafts: {},
})

export const LauncherRecentDraftsWiredEvents = UiSchema.TaggedEnum({
	RequestedResetForm: { values: opaque<LauncherV3FormValues>() },
})

type Message = typeof LauncherRecentDraftsWiredMessage.Type
type Events = typeof LauncherRecentDraftsWiredEvents.Type

const warnRecoveryUnavailable = (warned: boolean) => {
	if (!warned) {
		toast.warning('Draft backup is unavailable in this browser.')
	}
}

// The mutation of the React component: save through the API, wait for the sync cache to receive it, then settle the local copies.
const saveDraft = (controller: LauncherV3DraftController, persisted: PersistedDraft) =>
	mutate<void, Error, PersistedDraft>(
		{
			mutationKey: ['launcher-v3', 'save-draft'],
			mutationFn: async (variables) => {
				const { lifecycle, persistence } = controller
				const { client } = readApi()
				const syncInternal = readBridge(SyncInternalBridge)
				if (syncInternal === null) {
					throw new Error('useSyncInternal must be used within a SyncProvider')
				}
				const { confirmTx } = syncInternal
				const save = async (id: string) => {
					const response = await client.tasks.saveDraft({
						id,
						name: variables.durable.name || UNTITLED_DRAFT_NAME,
						slug: variables.durable.slug ?? null,
						defaultWorkingDirectory: variables.durable.defaultWorkingDirectory ?? null,
						ticketId: variables.durable.ticketId ?? null,
						ticketDescription: variables.durable.ticketDescription ?? null,
						ticketProvider: variables.durable.ticketProvider ?? null,
						githubConnectionId: variables.durable.githubConnectionId ?? null,
						ticketRepositoryId: variables.durable.ticketRepositoryId ?? null,
						ticketRepositoryFullName: variables.durable.ticketRepositoryFullName ?? null,
						workflowType: variables.durable.workflowType,
						worktreeTiming: variables.durable.worktreeTiming,
						autoAdvanceQuestionsToResearch: variables.durable.autoAdvanceQuestionsToResearch,
						autoAdvanceResearchToDesign: variables.durable.autoAdvanceResearchToDesign,
						autoAdvancePlanToWorktree: variables.durable.autoAdvancePlanToWorktree,
						autoAdvanceWorktreeToImplementation: variables.durable.autoAdvanceWorktreeToImplementation,
						autoAdvanceImplementationToPr: variables.durable.autoAdvanceImplementationToPr,
					})
					if (response.result === 'saved') {
						await confirmTx.tasks(response.transactionId)
					}
					return response
				}

				let id = lifecycle.ensureLaunchIdentity().draftId
				let response = await save(id)
				if (response.result === 'draft-id-unavailable') {
					const reassignment = lifecycle.reassignId()
					if (reassignment.result === 'upload-bound-conflict') {
						persistence.writeExtras(id, variables.local)
						persistence.writeRecovery(recoveryFromDraft(id, variables.local))
						throw new Error(UPLOAD_BOUND_DRAFT_IDENTITY_ERROR)
					}
					id = reassignment.replacementId
					lifecycle.ensureLaunchIdentity()
					response = await save(id)
				}
				if (response.result === 'draft-id-unavailable') {
					throw new Error('Draft ID unavailable')
				}
				if (!persistence.writeExtras(id, variables.local)) {
					throw new Error('Draft extras could not be verified')
				}
				for (const displacedId of lifecycle.takeDisplacedIds(id)) {
					persistence.removeRecovery(displacedId)
					persistence.removeExtras(displacedId)
					persistence.removeLaunchIdentity(displacedId)
				}
				persistence.removeRecovery(id)
			},
			onError: (error) => {
				toast.error(
					error instanceof Error && error.message === UPLOAD_BOUND_DRAFT_IDENTITY_ERROR
						? error.message
						: 'Could not save draft. Your work is still available on this device.',
				)
			},
		},
		persisted,
	)

// Whether `saveCurrentDraft` will run the mutation, which is what the "Saving draft..." status follows.
const savesToServer = (input: SaveInput): boolean => {
	const { lifecycle } = input.controller
	if (lifecycle.isCommitted()) {
		return false
	}
	const current = createLauncherV3DefaultValues(input.values)
	return (
		!input.disabled && launcherV3DraftIsMeaningful(current) && lifecycle.state() !== 'launching' && !!input.userId
	)
}

const saveCurrentDraft = (input: SaveInput): Effect.Effect<SaveOutcome> =>
	Effect.suspend(() => {
		const { values, disabled, userId, controller, warned } = input
		const { lifecycle, persistence } = controller
		if (lifecycle.isCommitted()) {
			return Effect.succeed({ saved: true, warned })
		}
		const current = createLauncherV3DefaultValues(values)
		if (disabled || !launcherV3DraftIsMeaningful(current)) {
			return Effect.succeed({ saved: true, warned })
		}
		if (lifecycle.state() === 'launching') {
			const persisted = toPersistedLauncherV3Draft(current)
			if (
				persistence.writeRecovery(recoveryFromDraft(lifecycle.ensureLaunchIdentity().draftId, persisted.local))
			) {
				return Effect.succeed({ saved: true, warned })
			}
			warnRecoveryUnavailable(warned)
			return Effect.succeed({
				saved: window.confirm('Draft backup is unavailable. Leave and lose this draft?'),
				warned: true,
			})
		}
		if (!userId) {
			return Effect.succeed({ saved: true, warned })
		}
		return saveDraft(controller, toPersistedLauncherV3Draft(current)).pipe(
			Effect.match({
				onSuccess: () => ({ saved: true, warned }),
				onFailure: () => ({ saved: false, warned }),
			}),
		)
	})

// The router asked whether to leave: save the draft, and block the navigation unless it was saved.
const SaveBeforeNavigation = Command.make(
	'app/launcherV3/SaveBeforeNavigation',
	{ args: { input: opaque<SaveInput>(), decide: opaque<(blocked: boolean) => void>() } },
	({ input, decide }) =>
		saveCurrentDraft(input).pipe(
			Effect.map(({ saved, warned }) => {
				decide(!saved)
				return LauncherRecentDraftsWiredMessage.CompletedSaveBeforeNavigation({ warned })
			}),
		),
)

// `restoreDraft(id)`: save what is on screen, then import the draft's row and make it the active draft.
const SaveBeforeRestore = Command.make(
	'app/launcherV3/SaveBeforeRestore',
	{
		args: {
			input: opaque<SaveInput>(),
			id: Schema.String,
			drafts: opaque<TaskDraftRows>(),
			baseline: opaque<LauncherV3FormValues>(),
		},
	},
	({ input, id, drafts, baseline }) =>
		saveCurrentDraft(input).pipe(
			Effect.map(({ saved, warned }) => {
				const draft = saved ? drafts.find((candidate) => candidate.id === id) : undefined
				if (!draft) {
					return LauncherRecentDraftsWiredMessage.CompletedSaveBeforeRestore({ warned, restored: null })
				}
				const { lifecycle, persistence } = input.controller
				const restored = importLauncherV3Draft({
					draftRow: draft,
					localExtras: persistence.readExtras(id),
					defaults: baseline,
				})
				lifecycle.setActive(id, { uploadBound: restored.attachments.length > 0 })
				return LauncherRecentDraftsWiredMessage.CompletedSaveBeforeRestore({ warned, restored })
			}),
		),
)

// The mount effect of the React component: a recovery copy left by an earlier page replaces an untouched form.
const RestoreRecovery = Command.make(
	'app/launcherV3/RestoreRecovery',
	{
		args: {
			values: opaque<LauncherV3FormValues>(),
			baseline: opaque<LauncherV3FormValues>(),
			controller: opaque<LauncherV3DraftController>(),
		},
	},
	({ values, baseline, controller }) =>
		Effect.sync(() => {
			const { lifecycle, persistence } = controller
			const recovery = persistence.readRecovery()
			if (!recovery || launcherV3DraftIsMeaningful(values)) {
				return Component.noop
			}
			const restored = importLauncherV3Draft({ localExtras: recovery.values, defaults: baseline })
			lifecycle.setActive(recovery.draftId, { uploadBound: restored.attachments.length > 0 })
			return LauncherRecentDraftsWiredMessage.CompletedRestoreRecovery({ restored })
		}),
)

// The debounced write of `DebouncedRecovery`.
const WriteRecovery = Command.make(
	'app/launcherV3/WriteRecovery',
	{
		args: {
			values: opaque<LauncherV3FormValues>(),
			controller: opaque<LauncherV3DraftController>(),
			warned: Schema.Boolean,
		},
	},
	({ values, controller, warned }) =>
		Effect.sync(() => {
			const { lifecycle, persistence } = controller
			if (lifecycle.isCommitted()) {
				return Component.noop
			}
			const draftId = lifecycle.ensureLaunchIdentity().draftId
			const persisted = toPersistedLauncherV3Draft(values)
			if (persistence.writeRecovery(recoveryFromDraft(draftId, persisted.local))) {
				return Component.noop
			}
			warnRecoveryUnavailable(warned)
			return LauncherRecentDraftsWiredMessage.CompletedWriteRecovery({ warned: true })
		}),
)

// `archiveDraft(id)`.
const ArchiveDraft = Command.make(
	'app/launcherV3/ArchiveDraft',
	{ args: { id: Schema.String, persistence: opaque<LauncherV3DraftPersistence>() } },
	({ id, persistence }) =>
		Effect.suspend(() => {
			const sync = readBridge(SyncBridge)
			const syncInternal = readBridge(SyncInternalBridge)
			if (sync === null || syncInternal === null) {
				return Effect.die(new Error('useTaskActions must be used within a SyncProvider'))
			}
			const taskActions = buildTaskActions(sync, syncInternal, readBridge(ApiBridge).client)
			return Effect.sync(() => {
				taskActions.archiveTask({ taskId: id, archived: true, cascadeToSessions: false })
				persistence.removeExtras(id)
				persistence.removeRecovery(id)
				persistence.removeLaunchIdentity(id)
			})
		}).pipe(Effect.as(Component.noop)),
)

// `navigate({ to: '/sessions', search: { tab: 'drafts' } })`.
const ViewAllDrafts = Command.make('app/launcherV3/ViewAllDrafts', {}, () =>
	navigate({ to: '/sessions', search: { tab: 'drafts' } }).pipe(Effect.as(Component.noop)),
)

// `useBlocker({ shouldBlockFn, enableBeforeUnload: false })`: one decision at a time, and a move out of a not-found page is never blocked.
const navigationDecisionStream = Stream.callback<Message>((queue) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const router = readRouter()
			const latch = createNavigationDecisionLatch()
			const isNotFound = (location: Parameters<typeof router.parseLocation>[0]) =>
				router.getMatchedRoutes(router.parseLocation(location).pathname)[2] === undefined
			return router.history.block({
				blockerFn: ({ currentLocation, nextLocation }) => {
					if (isNotFound(currentLocation) && !isNotFound(nextLocation)) {
						return false
					}
					return latch.run(
						() =>
							new Promise<boolean>((resolve) => {
								Queue.offerUnsafe(
									queue,
									LauncherRecentDraftsWiredMessage.RequestedNavigationDecision({ decide: resolve }),
								)
							}),
					)
				},
				enableBeforeUnload: false,
			})
		}),
		(unblock) => Effect.sync(unblock),
	),
)

type Context = Component.Update<Model, Message, Events, Props>

const saveInputOf = ($: Context): SaveInput => ({
	values: $.props.values,
	disabled: $.props.disabled ?? false,
	userId: $.model.userId,
	controller: $.props.draftController,
	warned: $.model.recoveryWarningShown,
})

const recentDraftsOf = (drafts: TaskDraftRows) =>
	// SAFETY: the rows `draftTasksStream` selects are the `DraftRow` columns the React component read.
	(drafts as DraftRow[]).slice(0, 5).map((draft) => ({
		id: draft.id,
		text: displayText(draft),
		timeLabel: draft.updated_at === null ? '' : formatTimestamp(new Date(Number(draft.updated_at))),
	}))

/**
 * `LauncherRecentDraftsWired(h, { props: { values, baseline, disabled?, draftController }, onEmit: { RequestedResetForm:
 * ({ values }) => msg } })`: the recent drafts under the composer, the debounced local backup of the form, the save of
 * the draft when the user leaves the page, and the "Saving draft..." status. Draws a `contents` box around the list and the
 * status, which React drew as a fragment; draws nothing when neither shows.
 */
export const LauncherRecentDraftsWired = Html.component({
	name: 'LauncherRecentDraftsWired',
	props: LauncherRecentDraftsWiredProps,
	model: LauncherRecentDraftsWiredModel,
	message: LauncherRecentDraftsWiredMessage,
	events: LauncherRecentDraftsWiredEvents,
}).make({
	init: ($) =>
		$.set({
			userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
			draftTasks: [],
			activeBaseline: $.props.baseline,
			hasRestored: Boolean($.props.draftController.lifecycle.activeId()),
			recoveryWarningShown: false,
			saving: false,
		}).run(
			RestoreRecovery.make({
				values: $.props.values,
				baseline: $.props.baseline,
				controller: $.props.draftController,
			}),
		),
	update: {
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedDraftTasks: ($, { drafts }) => $.evolve({ draftTasks: drafts }),
		RequestedNavigationDecision: ($, { decide }) => {
			const input = saveInputOf($)
			return $.evolve({ saving: savesToServer(input) || $.model.saving }).run(
				SaveBeforeNavigation.make({ input, decide }),
			)
		},
		WaitedRecoveryDebounce: ($) =>
			$.run(
				WriteRecovery.make({
					values: createLauncherV3DefaultValues($.props.values),
					controller: $.props.draftController,
					warned: $.model.recoveryWarningShown,
				}),
			),
		CompletedRestoreRecovery: ($, { restored }) =>
			$.evolve({ activeBaseline: restored, hasRestored: true }).emit(
				LauncherRecentDraftsWiredEvents.RequestedResetForm({ values: restored }),
			),
		CompletedWriteRecovery: ($, { warned }) => $.evolve({ recoveryWarningShown: (shown) => shown || warned }),
		CompletedSaveBeforeNavigation: ($, { warned }) =>
			$.evolve({ saving: false, recoveryWarningShown: (shown) => shown || warned }),
		CompletedSaveBeforeRestore: ($, { warned, restored }) => {
			const settled = $.evolve({ saving: false, recoveryWarningShown: (shown) => shown || warned })
			return restored === null
				? settled
				: settled
						.evolve({ activeBaseline: restored, hasRestored: true })
						.emit(LauncherRecentDraftsWiredEvents.RequestedResetForm({ values: restored }))
		},
		ClickedRestoreDraft: ($, { id }) => {
			const input = saveInputOf($)
			return $.evolve({ saving: savesToServer(input) || $.model.saving }).run(
				SaveBeforeRestore.make({ input, id, drafts: $.model.draftTasks, baseline: $.model.activeBaseline }),
			)
		},
		ClickedArchiveDraft: ($, { id }) =>
			$.run(ArchiveDraft.make({ id, persistence: $.props.draftController.persistence })),
		ClickedViewAllDrafts: ($) => $.run(ViewAllDrafts.make()),
	},
	subscriptions: ({ model, props }) => {
		const values = createLauncherV3DefaultValues(props.values)
		const recoveryKey = JSON.stringify(toPersistedLauncherV3Draft(values).local)
		return [
			Subscription.make(
				'user',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => LauncherRecentDraftsWiredMessage.ChangedUser({ userId })),
				),
			),
			Subscription.make('draft-tasks', [model.userId], ([userId]) =>
				draftTasksStream(userId).pipe(
					Stream.map((drafts) => LauncherRecentDraftsWiredMessage.ChangedDraftTasks({ drafts })),
				),
			),
			Subscription.make('navigation-blocker', navigationDecisionStream),
			// One backup write per change of the form's local values, once they have stood still.
			props.disabled !== true &&
				launcherV3DraftIsMeaningful(values) &&
				Subscription.make('recovery', [recoveryKey], () =>
					Stream.fromEffect(
						Effect.sleep(`${RECOVERY_DEBOUNCE_MS} millis`).pipe(
							Effect.as(LauncherRecentDraftsWiredMessage.WaitedRecoveryDebounce()),
						),
					),
				),
		]
	},
	view: (h, model) => {
		const { values, disabled = false } = h.props
		const parsed = createLauncherV3DefaultValues(values)
		const recentDrafts = recentDraftsOf(model.draftTasks)
		const visible =
			!disabled &&
			!model.hasRestored &&
			!launcherV3DraftIsMeaningful(parsed) &&
			!isLauncherV3Touched(parsed, model.activeBaseline) &&
			recentDrafts.length > 0
		const drafts = LauncherRecentDrafts(h, {
			drafts: recentDrafts,
			visible,
			disabled: disabled || model.saving,
			onRestore: (id) => LauncherRecentDraftsWiredMessage.ClickedRestoreDraft({ id }),
			onArchive: (id) => LauncherRecentDraftsWiredMessage.ClickedArchiveDraft({ id }),
			onViewAll: () => LauncherRecentDraftsWiredMessage.ClickedViewAllDrafts(),
		})
		const status = LauncherV3Status(h, {
			message: model.saving ? 'Saving draft...' : null,
			waiting: model.saving,
		})
		if (drafts === undefined && status === undefined) {
			return h.text('')
		}
		return h.div.class('contents').children(drafts, status)
	},
})
