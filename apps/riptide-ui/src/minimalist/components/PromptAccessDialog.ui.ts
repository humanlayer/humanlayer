import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Users } from 'lucide'

import type { UpdateMultiplayerPromptingParams } from '@/actions/multiplayer-prompting'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { type MultiplayerPromptingDuration, useSettingsStore } from '@/hooks/stores/settingsStore'
import type { useBrowserAuth } from '@/hooks/use-browser-auth'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { updateMultiplayerPrompting } from '@/hooks/useMultiplayerPromptingActions.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { taskOrgAclsStream, taskPermissionsOf, taskUserAclsStream } from '@/hooks/useTaskPermissions.ui'
import { memberFirstName, memberName } from '@/minimalist/lib/access'
import {
	promptSharingKeys,
	promptSharingOf,
	sessionAccessOf,
	sessionTaskOf,
	sharingClockStream,
} from '@/minimalist/lib/access.ui'
import { ActionState, canRunAction, idleAction, settledAction, startedAction } from '@/minimalist/lib/use-action.ui'

import { Dialog } from './Dialog.ui'

type AuthUser = ReturnType<typeof useBrowserAuth>['user']

const DURATIONS: ReadonlyArray<{ value: MultiplayerPromptingDuration; label: string; phrase: string }> = [
	{ value: '15m', label: '15 min', phrase: 'for 15 minutes' },
	{ value: '30m', label: '30 min', phrase: 'for 30 minutes' },
	{ value: '1h', label: '1 hour', phrase: 'for an hour' },
	{ value: '2h', label: '2 hours', phrase: 'for 2 hours' },
	{ value: '1d', label: '1 day', phrase: 'for a day' },
	{ value: 'unlimited', label: 'No limit', phrase: 'until you stop sharing' },
]

const CHANGE_FAILURE = 'Could not change who can prompt. Try again.'
const STOPPED = 'Stopped sharing. Only you can prompt this session.'

export const PromptAccessDialogProps = Schema.Struct({ session: opaque<Session>() })
export type PromptAccessDialogProps = typeof PromptAccessDialogProps.Type

export const PromptAccessDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
	RequestedToast: { text: Schema.String },
})

export const PromptAccessDialogModel = Schema.Struct({
	members: opaque<OrgMembersState>(),
	// The clock `usePromptSharing` read: epoch milliseconds, ticking while somebody is on the list.
	now: Schema.Number,
	selected: Schema.Array(Schema.String),
	duration: opaque<MultiplayerPromptingDuration>(),
	filter: Schema.String,
	action: ActionState,
})

export const PromptAccessDialogMessage = UiSchema.TaggedEnum({
	ChangedMembers: { members: opaque<OrgMembersState>() },
	Ticked: { now: Schema.Number },
	ToggledMember: { id: Schema.String },
	PickedDuration: { duration: opaque<MultiplayerPromptingDuration>() },
	UpdatedFilter: { value: Schema.String },
	SubmittedDialog: {},
	ClickedStop: {},
	RequestedCloseDialog: {},
	SucceededChange: { toast: Schema.String },
	FailedChange: {},
})

const ChangePromptAccess = Command.make(
	'app/minimalist/ChangePromptAccess',
	{
		args: {
			params: opaque<UpdateMultiplayerPromptingParams>(),
			rememberDuration: Schema.NullOr(opaque<MultiplayerPromptingDuration>()),
			toast: Schema.String,
		},
	},
	({ params, rememberDuration, toast }) =>
		updateMultiplayerPrompting(params).pipe(
			Effect.tap(() =>
				Effect.sync(() => {
					if (rememberDuration !== null) {
						useSettingsStore.getState().setMultiplayerPromptingLastDuration(rememberDuration)
					}
				}),
			),
			Effect.match({
				onSuccess: () => PromptAccessDialogMessage.SucceededChange({ toast }),
				onFailure: () => PromptAccessDialogMessage.FailedChange(),
			}),
		),
)

type DialogModel = typeof PromptAccessDialogModel.Type
type DialogUpdate = Component.Update<
	DialogModel,
	typeof PromptAccessDialogMessage.Type,
	typeof PromptAccessDialogEvents.Type,
	PromptAccessDialogProps
>

const membersOf = (model: DialogModel, session: Session) =>
	[...model.members.membersMap.values()]
		.filter((member) => member.id !== session.created_by)
		.sort((a, b) => memberName(a).localeCompare(memberName(b)))

const stopSharing = ($: DialogUpdate) =>
	$.evolve({ action: startedAction }).run(
		ChangePromptAccess.make({
			params: { sessionId: $.props.session.id, settings: { enabled: false } },
			rememberDuration: null,
			toast: STOPPED,
		}),
	)

const saveSharing = ($: DialogUpdate) => {
	const { session } = $.props
	const { selected, duration, members } = $.model
	const sharing = promptSharingOf(session, $.model.now)
	if (selected.length === 0) {
		return stopSharing($)
	}
	const addUserIds = selected.filter((id) => !sharing.userIds.includes(id))
	const removeUserIds = sharing.userIds.filter((id) => !selected.includes(id))
	const who =
		selected.length === 1 ? memberName(members.membersMap.get(selected[0] ?? '')) : `${selected.length} teammates`
	return $.evolve({ action: startedAction }).run(
		ChangePromptAccess.make({
			params: {
				sessionId: session.id,
				settings: {
					enabled: true,
					addUserIds: addUserIds.length > 0 ? addUserIds : undefined,
					removeUserIds: removeUserIds.length > 0 ? removeUserIds : undefined,
					duration,
				},
			},
			rememberDuration: duration,
			toast: `${who} can prompt ${DURATIONS.find((option) => option.value === duration)?.phrase ?? ''}`,
		}),
	)
}

/**
 * Who else may prompt this session, and for how long. Everyone on the list shares one countdown. Draw it only
 * while it is open:
 *   PromptAccessDialog(h, { props: { session }, onEmit: { RequestedClose: () => ..., RequestedToast: ({ text }) => ... } })
 */
export const PromptAccessDialog = Html.component({
	name: 'PromptAccessDialog',
	props: PromptAccessDialogProps,
	model: PromptAccessDialogModel,
	message: PromptAccessDialogMessage,
	events: PromptAccessDialogEvents,
}).make({
	init: ({ props }) => {
		const now = Date.now()
		const sharing = promptSharingOf(props.session, now)
		return {
			members: { membersMap: new Map(), isLoading: true },
			now,
			selected: sharing.active ? sharing.userIds : [],
			duration: useSettingsStore.getState().multiplayerPromptingLastDuration,
			filter: '',
			action: idleAction,
		}
	},
	update: {
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		Ticked: ($, { now }) => $.evolve({ now }),
		ToggledMember: ($, { id }) =>
			$.evolve({
				selected: (current) =>
					current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
			}),
		PickedDuration: ($, { duration }) => $.evolve({ duration }),
		UpdatedFilter: ($, { value }) => $.evolve({ filter: value }),
		SubmittedDialog: ($) => (canRunAction($.model.action) ? saveSharing($) : $.model),
		ClickedStop: ($) => (canRunAction($.model.action) ? stopSharing($) : $.model),
		RequestedCloseDialog: ($) => $.emit(PromptAccessDialogEvents.RequestedClose()),
		SucceededChange: ($, { toast }) =>
			$.evolve({ action: settledAction('inline', true, CHANGE_FAILURE) }).emit(
				PromptAccessDialogEvents.RequestedToast({ text: toast }),
				PromptAccessDialogEvents.RequestedClose(),
			),
		FailedChange: ($) => $.evolve({ action: settledAction('inline', false, CHANGE_FAILURE) }),
	},
	subscriptions: ({ props }) => {
		const keys = promptSharingKeys(props.session)
		return [
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => PromptAccessDialogMessage.ChangedMembers({ members }))),
			),
			Subscription.make('clock', [keys.startedAt, keys.expiresAt], ([startedAt, expiresAt]) =>
				sharingClockStream({ startedAt, expiresAt, tick: true }).pipe(
					Stream.map((now) => PromptAccessDialogMessage.Ticked({ now })),
				),
			),
		]
	},
	view: (h, model) => {
		const { session } = h.props
		const { selected, duration, filter, action } = model
		const sharing = promptSharingOf(session, model.now)
		const members = membersOf(model, session)
		const needle = filter.trim().toLowerCase()
		const shown = needle
			? members.filter((member) => `${memberName(member)} ${member.email}`.toLowerCase().includes(needle))
			: members
		const body =
			members.length === 0
				? [h.div.key('empty').class('note').children('No one else is in this organization yet.')]
				: [
						members.length > 6
							? h.input
									.key('find')
									.attrs({ 'aria-label': 'Find a teammate', placeholder: 'Find a teammate' })
									.class('people-find')
									.value(filter)
									.on('input', ({ value }) => PromptAccessDialogMessage.UpdatedFilter({ value }))
							: null,
						h.div
							.key('people')
							.class('people')
							.children(
								shown.map((member) =>
									h.label
										.key(member.id)
										.class('person')
										.children(
											h.input
												.attrs({ type: 'checkbox' })
												.checked(selected.includes(member.id))
												.disabled(action.pending)
												.on('change', () =>
													PromptAccessDialogMessage.ToggledMember({ id: member.id }),
												),
											h.span.class('n').children(memberName(member)),
											member.firstName || member.lastName
												? h.span.class('e').children(member.email)
												: null,
										),
								),
								shown.length === 0
									? h.div.key('no-match').class('note').children(`No teammate matches “${filter}”.`)
									: null,
							),
						h.div
							.key('time-limit')
							.class('lbl')
							.children(sharing.active ? 'Time limit, counted from now' : 'Time limit'),
						h.div
							.key('durations')
							.class('seg fill')
							.children(
								DURATIONS.map((option) =>
									h.button
										.key(option.value)
										.attrs({ type: 'button' })
										.class(duration === option.value ? 'on' : undefined)
										.on('click', () =>
											PromptAccessDialogMessage.PickedDuration({ duration: option.value }),
										)
										.children(option.label),
								),
							),
					]
		return Dialog(h, {
			title: 'Let teammates prompt',
			description:
				'They can send messages and answer approvals in this session. They need edit access to the task.',
			busy: action.pending,
			error: action.error,
			onClose: PromptAccessDialogMessage.RequestedCloseDialog(),
			onSubmit: PromptAccessDialogMessage.SubmittedDialog(),
			children: [
				...body,
				h.div.class('dialog-actions').children(
					sharing.active
						? h.button
								.attrs({ type: 'button' })
								.class('btn aside')
								.disabled(action.pending)
								.on('click', PromptAccessDialogMessage.ClickedStop())
								.children('Stop sharing')
						: null,
					h.button
						.attrs({ type: 'button' })
						.class('btn')
						.disabled(action.pending)
						.on('click', PromptAccessDialogMessage.RequestedCloseDialog())
						.children('Cancel'),
					h.button
						.attrs({ type: 'submit' })
						.class('btn primary')
						.disabled(action.pending || (selected.length === 0 && !sharing.active))
						.children(action.pending ? 'Saving…' : sharing.active ? 'Save' : 'Share'),
				),
			],
		})
	},
})

type OrgAclRow = { readonly permission_level: string }
type UserAclRow = { readonly permission_level: string; readonly subject_user_id: string }

// The sync context's ACL collections, restarted when it changes, as the hook's queries were.
const orgAclsStreamOf = (taskId: string | undefined): Stream.Stream<ReadonlyArray<OrgAclRow>> =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap(
			(sync): Stream.Stream<ReadonlyArray<OrgAclRow>> =>
				sync === null
					? Stream.make([])
					: taskOrgAclsStream(sync.taskOrganizationAclsCollection, taskId).pipe(
							Stream.map((read) =>
								(read.data ?? []).map((acl) => ({ permission_level: acl.permission_level })),
							),
						),
		),
	)

const userAclsStreamOf = (
	taskId: string | undefined,
	userId: string | undefined,
): Stream.Stream<ReadonlyArray<UserAclRow>> =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap(
			(sync): Stream.Stream<ReadonlyArray<UserAclRow>> =>
				sync === null
					? Stream.make([])
					: taskUserAclsStream(sync.taskUserAclsCollection, taskId, userId).pipe(
							Stream.map((read) =>
								(read.data ?? []).map((acl) => ({
									permission_level: acl.permission_level,
									subject_user_id: acl.subject_user_id,
								})),
							),
						),
		),
	)

export const SharingPillProps = Schema.Struct({ session: opaque<Session>() })
export type SharingPillProps = typeof SharingPillProps.Type

export const SharingPillEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const SharingPillModel = Schema.Struct({
	user: opaque<AuthUser>(),
	members: opaque<OrgMembersState>(),
	orgAcls: Schema.Array(opaque<OrgAclRow>()),
	userAcls: Schema.Array(opaque<UserAclRow>()),
	now: Schema.Number,
	open: Schema.Boolean,
})

export const SharingPillMessage = UiSchema.TaggedEnum({
	ChangedUser: { user: opaque<AuthUser>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedOrgAcls: { acls: Schema.Array(opaque<OrgAclRow>()) },
	ChangedUserAcls: { acls: Schema.Array(opaque<UserAclRow>()) },
	Ticked: { now: Schema.Number },
	ClickedPill: {},
	RequestedCloseDialog: {},
	RequestedToastDialog: { text: Schema.String },
})

/**
 * "2 can prompt · 42m" in the thread header while sharing is on; the creator clicks it to change the list.
 *   SharingPill(h, { props: { session }, onEmit: { RequestedToast: ({ text }) => ... } })
 * It reads the sync context for who may manage the session. It draws a wrapper with `display: contents` around the
 * button and its dialog, so the React pill, which is a direct child of the title bar, stays the one in use.
 */
export const SharingPill = Html.component({
	name: 'SharingPill',
	props: SharingPillProps,
	model: SharingPillModel,
	message: SharingPillMessage,
	events: SharingPillEvents,
}).make({
	init: () => ({
		user: null,
		members: { membersMap: new Map(), isLoading: true },
		orgAcls: [],
		userAcls: [],
		now: Date.now(),
		open: false,
	}),
	update: {
		ChangedUser: ($, { user }) => $.evolve({ user }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedOrgAcls: ($, { acls }) => $.evolve({ orgAcls: acls }),
		ChangedUserAcls: ($, { acls }) => $.evolve({ userAcls: acls }),
		Ticked: ($, { now }) => $.evolve({ now }),
		ClickedPill: ($) => $.evolve({ open: true }),
		RequestedCloseDialog: ($) => $.evolve({ open: false }),
		RequestedToastDialog: ($, { text }) => $.emit(SharingPillEvents.RequestedToast({ text })),
	},
	subscriptions: ({ props, model }) => {
		const { session } = props
		const keys = promptSharingKeys(session)
		const task = sessionTaskOf(session)
		return [
			Subscription.make(
				'auth-user',
				browserAuthStream().pipe(Stream.map((auth) => SharingPillMessage.ChangedUser({ user: auth.user }))),
			),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(Stream.map((members) => SharingPillMessage.ChangedMembers({ members }))),
			),
			Subscription.make('org-acls', [task?.id ?? null], ([taskId]) =>
				orgAclsStreamOf(taskId ?? undefined).pipe(
					Stream.map((acls) => SharingPillMessage.ChangedOrgAcls({ acls })),
				),
			),
			Subscription.make('user-acls', [task?.id ?? null, model.user?.id ?? null], ([taskId, userId]) =>
				userAclsStreamOf(taskId ?? undefined, userId ?? undefined).pipe(
					Stream.map((acls) => SharingPillMessage.ChangedUserAcls({ acls })),
				),
			),
			Subscription.make('clock', [keys.startedAt, keys.expiresAt], ([startedAt, expiresAt]) =>
				sharingClockStream({ startedAt, expiresAt, tick: true }).pipe(
					Stream.map((now) => SharingPillMessage.Ticked({ now })),
				),
			),
		]
	},
	view: (h, model) => {
		const { session } = h.props
		const sharing = promptSharingOf(session, model.now)
		if (!sharing.active) {
			return h.text('')
		}
		const userId = model.user?.id
		const taskPermissions = taskPermissionsOf(sessionTaskOf(session), userId, model.orgAcls, model.userAcls)
		// Only `canManageSession` is read: it does not depend on the organization's setting or on the clock.
		const canManage = sessionAccessOf(session, userId, taskPermissions, true, model.now).canManageSession
		const { membersMap } = model.members
		const people = sharing.userIds.map((id) => memberName(membersMap.get(id)))
		const who =
			sharing.userIds.length === 1
				? memberFirstName(membersMap.get(sharing.userIds[0] ?? ''))
				: `${people.length} people`
		const label = `${who} can prompt${sharing.left ? ` · ${sharing.left}` : ''}`
		const title = `${people.join(', ')} can prompt this session${sharing.left ? ` for ${sharing.left} more` : ''}`
		const icon = Icon(h, 'Users', Users, { class: 'i sm', strokeWidth: 1.6 })
		if (!canManage) {
			return h.span.class('muted sharing').attrs({ title }).children(icon, label)
		}
		return h.div.style({ display: 'contents' }).children(
			h.button
				.attrs({ type: 'button', title })
				.class('btn ghost sharing')
				.on('click', SharingPillMessage.ClickedPill())
				.children(icon, label),
			model.open
				? PromptAccessDialog(h, {
						props: { session },
						onEmit: {
							RequestedClose: () => SharingPillMessage.RequestedCloseDialog(),
							RequestedToast: ({ text }) => SharingPillMessage.RequestedToastDialog({ text }),
						},
					})
				: null,
		)
	},
})
