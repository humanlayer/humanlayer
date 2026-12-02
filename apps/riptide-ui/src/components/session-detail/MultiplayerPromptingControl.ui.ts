import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { MultiplayerPromptingEnableDialog } from '@humanlayer/ui/components/multiplayer-prompting-enable-dialog.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Schema, Stream } from 'effect'
import { Users } from 'lucide'
import { toast } from 'sonner'

import type { UpdateMultiplayerPromptingParams } from '@/actions/multiplayer-prompting'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { readApi } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import type { ResponsePresenceSnapshot } from '@/hooks/session-detail/response-editor-presence'
import type { SessionDetailSession } from '@/hooks/session-detail/useSessionDetailData.ui'
import { type MultiplayerPromptingDuration, useSettingsStore } from '@/hooks/stores/settingsStore'
import { readMultiplayerPromptingActions } from '@/hooks/useMultiplayerPromptingActions.ui'
import {
	formatMultiplayerPromptingCountdown,
	isMultiplayerPromptingActive,
} from '@/hooks/useMultiplayerPromptingNow.ui'
import { multiplayerPromptingNowStream } from '@/hooks/useMultiplayerPromptingNow.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { captureException } from '@/integrations/sentry/sentry'

import { MultiplayerPromptingDialog } from './MultiplayerPromptingDialog.ui'
import { MultiplayerPromptingStatus } from './MultiplayerPromptingStatus.ui'
import {
	multiplayerPresenceStream,
	projectMultiplayerPresence,
	type ResponsePresenceStore,
} from './response-editor-presence-context.ui'

export function reportMultiplayerPromptingMutationError(
	error: unknown,
	message: string,
	errorType: string,
	sessionId: string,
) {
	toast.error(message)
	captureException(error instanceof Error ? error : new Error(String(error)), {
		tags: { error_type: errorType },
		extra: { sessionId },
	})
}

// `MultiplayerPromptingControl` drew a fragment: the status or the invite button, then the dialog. A view is one node,
// so the port is two components the caller draws side by side, in this order:
//   MultiplayerPromptingControl(h, { props: { isOwner, session, presenceStore }, onEmit: { RequestedOpen: () => msg } }),
//   MultiplayerPromptingControlDialog(h, { props: { isOwner, session, open }, onEmit: { RequestedClose: () => msg } })
// `presenceStore` is what `ResponseEditorPresenceContext` held (`null` when there is none). The dialog is a top-layer
// popup, so it adds nothing to the layout; give each of the two a `key` when the caller draws several.

const noMembers: OrgMembersState = { membersMap: new Map(), isLoading: true }

const rosterOf = (session: SessionDetailSession): string[] => session.multiplayer_prompting_user_ids ?? []

const isActiveAt = (session: SessionDetailSession, now: number): boolean =>
	isMultiplayerPromptingActive(
		rosterOf(session),
		session.multiplayer_prompting_started_at,
		session.multiplayer_prompting_expires_at,
		now,
	)

const countdownAt = (session: SessionDetailSession, now: number): string =>
	formatMultiplayerPromptingCountdown(session.multiplayer_prompting_expires_at, now)

// `useMultiplayerPromptingNow(expiresAt)`, keyed on the expiry as the hook keyed its query.
const nowSubscription = <Msg>(session: SessionDetailSession, toMessage: (now: number) => Msg) =>
	Subscription.make('prompting-now', [session.multiplayer_prompting_expires_at?.toString() ?? null], ([key]) =>
		multiplayerPromptingNowStream(key === null ? null : BigInt(key)).pipe(Stream.map(toMessage)),
	)

const ControlMessage = UiSchema.TaggedEnum({
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	Ticked: { now: Schema.Number },
	ChangedPresence: { presence: opaque<ResponsePresenceSnapshot | null>() },
	ClickedOpen: {},
	RequestedManageStatus: {},
})

const ControlEvents = UiSchema.TaggedEnum({ RequestedOpen: {} })

// The status of an active session, or the button that opens the dialog. Nothing for a guest while it is not active.
export const MultiplayerPromptingControl = Html.component({
	name: 'MultiplayerPromptingControl',
	props: Schema.Struct({
		isOwner: Schema.Boolean,
		session: opaque<SessionDetailSession>(),
		presenceStore: opaque<ResponsePresenceStore | null>(),
	}),
	model: Schema.Struct({
		members: opaque<OrgMembersState>(),
		now: Schema.Number,
		presence: opaque<ResponsePresenceSnapshot | null>(),
	}),
	message: ControlMessage,
	events: ControlEvents,
}).make({
	init: () => ({ members: noMembers, now: Date.now(), presence: null }),
	update: {
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		Ticked: ($, { now }) => $.evolve({ now }),
		ChangedPresence: ($, { presence }) => $.evolve({ presence }),
		ClickedOpen: ($) => $.emit(ControlEvents.RequestedOpen()),
		RequestedManageStatus: ($) => $.emit(ControlEvents.RequestedOpen()),
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => ControlMessage.ChangedOrgMembers({ members }))),
		),
		nowSubscription(props.session, (now) => ControlMessage.Ticked({ now })),
		Subscription.make('presence', [props.session.id, props.presenceStore === null], () =>
			multiplayerPresenceStream(props.presenceStore).pipe(
				Stream.map((presence) => ControlMessage.ChangedPresence({ presence })),
			),
		),
	],
	view: (h, model) => {
		const { isOwner, session } = h.props
		const active = isActiveAt(session, model.now)
		if (!isOwner && !active) {
			return h.text('')
		}
		const { membersMap } = model.members
		const roster = rosterOf(session)
		const participants = roster.map((id) => membersMap.get(id) ?? { id, email: '' })
		const countdown = countdownAt(session, model.now)
		if (!isOwner) {
			return MultiplayerPromptingStatus(h, {
				props: {
					participants,
					...projectMultiplayerPresence(model.presence, session.created_by, roster, membersMap),
					countdown,
					isOwner: false,
				},
				onEmit: { RequestedManage: () => undefined },
			})
		}
		if (active) {
			return MultiplayerPromptingStatus(h, {
				props: {
					participants,
					...projectMultiplayerPresence(model.presence, session.created_by, roster, membersMap),
					countdown,
					isOwner: true,
				},
				onEmit: { RequestedManage: () => ControlMessage.RequestedManageStatus() },
			})
		}
		return Tooltip(h, {
			props: {},
			view: (tooltip) =>
				TooltipTrigger(
					tooltip,
					Button(h, { variant: 'ghost', size: 'sm', class: 'h-7 px-2' })
						.on('click', ControlMessage.ClickedOpen())
						.attr('aria-label', 'Multiplayer Prompting'),
				).children(
					Icon(h, 'Users', Users, { class: 'size-4' }),
					TooltipContent(h, tooltip, { children: ['multiplayer prompting'] }),
				),
		})
	},
})

const DialogMessage = UiSchema.TaggedEnum({
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	Ticked: { now: Schema.Number },
	ChangedMultiplayerPromptingEnabled: { enabled: Schema.Boolean },
	ChangedLastDuration: { duration: opaque<MultiplayerPromptingDuration>() },
	ChangedIsAdmin: { isAdmin: Schema.Boolean },
	RequestedCloseDialog: {},
	RequestedSaveDialog: { userIds: Schema.Array(Schema.String), duration: opaque<MultiplayerPromptingDuration>() },
	RequestedEndDialog: {},
	RequestedEnableDialog: {},
	SucceededEnableMultiplayerPrompting: {},
	SucceededSaveMultiplayerPrompting: { duration: opaque<MultiplayerPromptingDuration>() },
	SucceededEndMultiplayerPrompting: {},
	FailedMultiplayerPromptingMutation: {},
})

const DialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

// What the request rejected with, kept as the cause so the report sees the original error.
class MultiplayerPromptingRequestFailed extends Data.TaggedError('MultiplayerPromptingRequestFailed')<{
	readonly cause: unknown
}> {}

const failureReport = (
	error: MultiplayerPromptingRequestFailed,
	message: string,
	errorType: string,
	sessionId: string,
) =>
	Effect.sync(() => {
		reportMultiplayerPromptingMutationError(error.cause, message, errorType, sessionId)
		return DialogMessage.FailedMultiplayerPromptingMutation()
	})

const EnableMultiplayerPrompting = Command.make(
	'app/multiplayer-prompting/EnableMultiplayerPrompting',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.tryPromise({
			try: () => readApi().client.auth.admin.organizations.settings.set({ multiplayerPromptingEnabled: true }),
			catch: (cause) => new MultiplayerPromptingRequestFailed({ cause }),
		}).pipe(
			Effect.matchEffect({
				onSuccess: () =>
					Effect.sync(() => {
						useSettingsStore.setState((state) => ({
							orgSettings: { ...state.orgSettings, multiplayerPromptingEnabled: true },
						}))
						toast.success('Multiplayer Prompting enabled for your organization')
						return DialogMessage.SucceededEnableMultiplayerPrompting()
					}),
				onFailure: (error) =>
					failureReport(
						error,
						'Could not enable Multiplayer Prompting',
						'multiplayer_prompting_enable_failed',
						sessionId,
					),
			}),
		),
)

const SaveMultiplayerPrompting = Command.make(
	'app/multiplayer-prompting/SaveMultiplayerPrompting',
	{
		args: {
			sessionId: Schema.String,
			request: opaque<UpdateMultiplayerPromptingParams>(),
			duration: opaque<MultiplayerPromptingDuration>(),
		},
	},
	({ sessionId, request, duration }) =>
		Effect.tryPromise({
			try: () => readMultiplayerPromptingActions().update(request),
			catch: (cause) => new MultiplayerPromptingRequestFailed({ cause }),
		}).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.succeed(DialogMessage.SucceededSaveMultiplayerPrompting({ duration })),
				onFailure: (error) =>
					failureReport(
						error,
						'Could not update Multiplayer Prompting',
						'multiplayer_prompting_update_failed',
						sessionId,
					),
			}),
		),
)

const EndMultiplayerPrompting = Command.make(
	'app/multiplayer-prompting/EndMultiplayerPrompting',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.tryPromise({
			try: () => readMultiplayerPromptingActions().update({ sessionId, settings: { enabled: false } }),
			catch: (cause) => new MultiplayerPromptingRequestFailed({ cause }),
		}).pipe(
			Effect.matchEffect({
				onSuccess: () =>
					Effect.sync(() => {
						toast.success('Multiplayer Prompting ended')
						return DialogMessage.SucceededEndMultiplayerPrompting()
					}),
				onFailure: (error) =>
					failureReport(
						error,
						'Could not end Multiplayer Prompting',
						'multiplayer_prompting_end_failed',
						sessionId,
					),
			}),
		),
)

// `onSuccess` of the save: remember the duration and toast with what the session is now.
const AnnounceSavedMultiplayerPrompting = Command.make(
	'app/multiplayer-prompting/AnnounceSavedMultiplayerPrompting',
	{ args: { duration: opaque<MultiplayerPromptingDuration>(), active: Schema.Boolean } },
	({ duration, active }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setMultiplayerPromptingLastDuration(duration)
			toast.success(active ? 'Multiplayer Prompting updated' : 'Prompt access granted')
			return Component.noop
		}),
)

const DialogDef = Html.component({
	name: 'MultiplayerPromptingControlDialog',
	props: Schema.Struct({
		isOwner: Schema.Boolean,
		session: opaque<SessionDetailSession>(),
		open: Schema.Boolean,
	}),
	model: Schema.Struct({
		members: opaque<OrgMembersState>(),
		now: Schema.Number,
		multiplayerPromptingEnabled: Schema.Boolean,
		lastDuration: opaque<MultiplayerPromptingDuration>(),
		isAdmin: Schema.Boolean,
		// Mutations in flight: the dialog's `isPending` while it is above zero.
		pending: Schema.Number,
	}),
	message: DialogMessage,
	events: DialogEvents,
})

// The dialog of the control: the roster form when Multiplayer Prompting is enabled for the organization, the enable
// confirmation for an admin, and a notice for anyone else. Draws nothing for a guest. It owns the three mutations.
export const MultiplayerPromptingControlDialog = DialogDef.make({
	init: () => {
		const settings = useSettingsStore.getState()
		return {
			members: noMembers,
			now: Date.now(),
			multiplayerPromptingEnabled: settings.orgSettings.multiplayerPromptingEnabled,
			lastDuration: settings.multiplayerPromptingLastDuration,
			isAdmin: false,
			pending: 0,
		}
	},
	update: {
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		Ticked: ($, { now }) => $.evolve({ now }),
		ChangedMultiplayerPromptingEnabled: ($, { enabled }) => $.evolve({ multiplayerPromptingEnabled: enabled }),
		ChangedLastDuration: ($, { duration }) => $.evolve({ lastDuration: duration }),
		ChangedIsAdmin: ($, { isAdmin }) => $.evolve({ isAdmin }),
		RequestedCloseDialog: ($) => $.emit(DialogEvents.RequestedClose()),
		RequestedSaveDialog: ($, { userIds, duration }) => {
			const { session } = $.props
			const roster = rosterOf(session)
			const currentRosterUserIds = new Set(roster)
			const selectedUserIds = new Set(userIds)
			const addUserIds = userIds.filter((id) => !currentRosterUserIds.has(id))
			const removeUserIds = roster.filter((id) => !selectedUserIds.has(id))
			return $.evolve({ pending: (count) => count + 1 }).run(
				SaveMultiplayerPrompting.make({
					sessionId: session.id,
					request: {
						sessionId: session.id,
						settings: {
							enabled: true,
							addUserIds: addUserIds.length > 0 ? addUserIds : undefined,
							removeUserIds: removeUserIds.length > 0 ? removeUserIds : undefined,
							duration,
						},
					},
					duration,
				}),
			)
		},
		RequestedEndDialog: ($) =>
			$.evolve({ pending: (count) => count + 1 }).run(
				EndMultiplayerPrompting.make({ sessionId: $.props.session.id }),
			),
		RequestedEnableDialog: ($) =>
			$.evolve({ pending: (count) => count + 1 }).run(
				EnableMultiplayerPrompting.make({ sessionId: $.props.session.id }),
			),
		SucceededEnableMultiplayerPrompting: ($) =>
			$.evolve({ pending: (count) => count - 1 }).emit(DialogEvents.RequestedClose()),
		SucceededSaveMultiplayerPrompting: ($, { duration }) =>
			$.evolve({ pending: (count) => count - 1 })
				.emit(DialogEvents.RequestedClose())
				.run(
					AnnounceSavedMultiplayerPrompting.make({
						duration,
						active: isActiveAt($.props.session, $.model.now),
					}),
				),
		SucceededEndMultiplayerPrompting: ($) =>
			$.evolve({ pending: (count) => count - 1 }).emit(DialogEvents.RequestedClose()),
		FailedMultiplayerPromptingMutation: ($) => $.evolve({ pending: (count) => count - 1 }),
	},
	subscriptions: ({ model, props }) => {
		const componentName = model.multiplayerPromptingEnabled
			? 'MultiplayerPromptingDialog'
			: 'MultiplayerPromptingEnableDialog'
		return [
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => DialogMessage.ChangedOrgMembers({ members }))),
			),
			nowSubscription(props.session, (now) => DialogMessage.Ticked({ now })),
			Subscription.make(
				'multiplayer-prompting-enabled',
				zustandStream(useSettingsStore, (state) => state.orgSettings.multiplayerPromptingEnabled).pipe(
					Stream.map((enabled) => DialogMessage.ChangedMultiplayerPromptingEnabled({ enabled })),
				),
			),
			Subscription.make(
				'last-duration',
				zustandStream(useSettingsStore, (state) => state.multiplayerPromptingLastDuration).pipe(
					Stream.map((duration) => DialogMessage.ChangedLastDuration({ duration })),
				),
			),
			Subscription.make(
				'is-admin',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.roles?.includes('admin') ?? false),
					Stream.changes,
					Stream.map((isAdmin) => DialogMessage.ChangedIsAdmin({ isAdmin })),
				),
			),
			// `HotkeyScopeBoundary isActive={open}` around the roster dialog and the enable dialog.
			props.isOwner &&
				props.open &&
				(model.multiplayerPromptingEnabled || model.isAdmin) &&
				Subscription.make('dialog-scope', [componentName], ([name]) =>
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.MULTIPLAYER_PROMPTING_DIALOG,
						rootScopeDisabled: true,
						componentName: name ?? undefined,
					}),
				),
		]
	},
	view: (h, model) => {
		const { isOwner, session, open } = h.props
		if (!isOwner) {
			return h.text('')
		}
		const isPending = model.pending > 0
		if (model.multiplayerPromptingEnabled) {
			const roster = rosterOf(session)
			const active = isActiveAt(session, model.now)
			const members = [...model.members.membersMap.values()].filter((member) => member.id !== session.created_by)
			return MultiplayerPromptingDialog(h, {
				key: `${open}-${roster.join(',')}`,
				props: {
					open,
					members,
					currentUserIds: active ? roster : [],
					activeLabel: active ? `${countdownAt(session, model.now)} left` : undefined,
					initialDuration: model.lastDuration,
					isPending,
				},
				onEmit: {
					RequestedClose: () => DialogMessage.RequestedCloseDialog(),
					RequestedSave: ({ userIds, duration }) => DialogMessage.RequestedSaveDialog({ userIds, duration }),
					RequestedEnd: () => DialogMessage.RequestedEndDialog(),
				},
			})
		}
		if (model.isAdmin) {
			return MultiplayerPromptingEnableDialog(h, {
				props: { open, isPending, hotkeyScope: HOTKEY_SCOPES.MULTIPLAYER_PROMPTING_DIALOG },
				onEmit: {
					Confirmed: () => DialogMessage.RequestedEnableDialog(),
					RequestedClose: () => DialogMessage.RequestedCloseDialog(),
				},
			})
		}
		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => DialogMessage.RequestedCloseDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog).children('Multiplayer Prompting'),
							DialogDescription(h, dialog).children(
								'Multiplayer Prompting is disabled for your organization. Ask an organization admin to enable it.',
							),
						),
						DialogFooter(h).children(
							Button(h).on('click', DialogMessage.RequestedCloseDialog()).children('Close'),
						),
					],
				}) ?? h.text(''),
		})
	},
})
