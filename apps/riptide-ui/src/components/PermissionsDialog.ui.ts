import type { View } from '@effect/ui'
import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { Settings, Trash2 } from 'lucide'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type SharingActions, sharingActionsStream } from '@/hooks/useSharingActions.ui'

import { UserSelector } from './UserSelector.ui'

const PermissionLevel = Schema.Literals(['read', 'edit'])

const Member = Schema.Struct({
	id: Schema.String,
	email: Schema.String,
	firstName: Schema.optional(Schema.String),
	lastName: Schema.optional(Schema.String),
	profilePictureUrl: Schema.optional(Schema.String),
})

const Acl = Schema.Struct({ id: Schema.String, permissionLevel: Schema.String })

const UserAcl = Schema.Struct({ id: Schema.String, subjectUserId: Schema.String, permissionLevel: Schema.String })

export const PermissionsDialogProps = Schema.Struct({
	taskId: Schema.String,
	isOpen: Schema.Boolean,
})

// `onOpenChange(false)`: the dialog has no trigger, so it never asks to be opened.
export const PermissionsDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

const PermissionsDialogMessage = UiSchema.TaggedEnum({
	ChangedOrgAcl: { acl: Schema.NullOr(Acl) },
	ChangedUserAcls: { acls: Schema.Array(UserAcl) },
	ChangedMembers: { members: Schema.Array(Member) },
	ChangedCurrentUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedSharingActions: { actions: Schema.NullOr(opaque<SharingActions>()) },
	RequestedCloseDialog: {},
	PickedOrgPermission: { value: Schema.String },
	PickedUserPermission: { aclId: Schema.String, subjectUserId: Schema.String, value: Schema.String },
	PickedUserToAdd: { userId: Schema.String },
	ClickedRemoveUser: { aclId: Schema.String, subjectUserId: Schema.String },
})

// A nested headless child's `R` is `any` until it is annotated.
type Content = View.Content<typeof PermissionsDialogMessage.Type, never>

const PERMISSION_ITEMS = [
	{ value: 'read', label: 'Read' },
	{ value: 'edit', label: 'Edit' },
]

const isPermissionLevel = Schema.is(PermissionLevel)

const getUserInitials = (firstName?: string, lastName?: string, email?: string): string => {
	if (firstName || lastName) {
		return `${firstName?.[0] || ''}${lastName?.[0] || ''}`.toUpperCase()
	}
	return email ? email.charAt(0).toUpperCase() : '?'
}

const UpdateOrgPermission = Command.make(
	'app/permissions-dialog/UpdateOrgPermission',
	{
		args: {
			actions: opaque<SharingActions>(),
			taskId: Schema.String,
			permissionLevel: PermissionLevel,
			existingAclId: Schema.optional(Schema.String),
		},
	},
	({ actions, taskId, permissionLevel, existingAclId }) =>
		Effect.tryPromise(
			() => actions.updateOrgSharing({ taskId, permissionLevel, existingAclId }).isPersisted.promise,
		).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.sync(() => toast.success(`Organization access set to ${permissionLevel}`)),
				onFailure: () => Effect.sync(() => toast.error('Failed to update organization access')),
			}),
			Effect.as(Component.noop),
		),
)

// The three user handlers differ only in the permission and the toasts.
const PersistUserPermission = Command.make(
	'app/permissions-dialog/PersistUserPermission',
	{
		args: {
			actions: opaque<SharingActions>(),
			taskId: Schema.String,
			subjectUserId: Schema.String,
			permissionLevel: Schema.NullOr(PermissionLevel),
			existingAclId: Schema.optional(Schema.String),
			succeeded: Schema.String,
			failed: Schema.String,
		},
	},
	({ actions, taskId, subjectUserId, permissionLevel, existingAclId, succeeded, failed }) =>
		Effect.tryPromise(
			() =>
				actions.updateUserSharing({ taskId, subjectUserId, permissionLevel, existingAclId }).isPersisted
					.promise,
		).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.sync(() => toast.success(succeeded)),
				onFailure: () => Effect.sync(() => toast.error(failed)),
			}),
			Effect.as(Component.noop),
		),
)

// Manage permissions: the organization's access level and a list of per-user grants for a task.
// A dialog with no trigger: draw it as `PermissionsDialog(h, { props: { taskId, isOpen }, onEmit: { RequestedClose: () => msg } })`.
export const PermissionsDialog = Html.component({
	name: 'PermissionsDialog',
	props: PermissionsDialogProps,
	model: Schema.Struct({
		orgAcl: Schema.NullOr(Acl),
		userAcls: Schema.Array(UserAcl),
		members: Schema.Array(Member),
		currentUserId: Schema.NullOr(Schema.String),
		sharingActions: Schema.NullOr(opaque<SharingActions>()),
	}),
	message: PermissionsDialogMessage,
	events: PermissionsDialogEvents,
}).make({
	init: () => ({ orgAcl: null, userAcls: [], members: [], currentUserId: null, sharingActions: null }),
	update: {
		ChangedOrgAcl: ($, { acl }) => $.evolve({ orgAcl: acl }),
		ChangedUserAcls: ($, { acls }) => $.evolve({ userAcls: acls }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedCurrentUserId: ($, { userId }) => $.evolve({ currentUserId: userId }),
		ChangedSharingActions: ($, { actions }) => $.evolve({ sharingActions: actions }),
		RequestedCloseDialog: ($) => $.emit(PermissionsDialogEvents.RequestedClose()),
		PickedOrgPermission: ($, { value }) => {
			const actions = $.model.sharingActions
			if (actions === null || !isPermissionLevel(value)) {
				return $.model
			}
			return $.evolve({}).run(
				UpdateOrgPermission.make({
					actions,
					taskId: $.props.taskId,
					permissionLevel: value,
					existingAclId: $.model.orgAcl?.id,
				}),
			)
		},
		PickedUserPermission: ($, { aclId, subjectUserId, value }) => {
			const actions = $.model.sharingActions
			const permissionLevel = value === 'remove' ? null : value
			if (actions === null || (permissionLevel !== null && !isPermissionLevel(permissionLevel))) {
				return $.model
			}
			return $.evolve({}).run(
				PersistUserPermission.make({
					actions,
					taskId: $.props.taskId,
					subjectUserId,
					permissionLevel,
					existingAclId: aclId,
					succeeded:
						permissionLevel === null
							? 'User permission removed'
							: `User permission set to ${permissionLevel}`,
					failed: 'Failed to update user permission',
				}),
			)
		},
		PickedUserToAdd: ($, { userId }) => {
			const actions = $.model.sharingActions
			if (actions === null) {
				return $.model
			}
			return $.evolve({}).run(
				PersistUserPermission.make({
					actions,
					taskId: $.props.taskId,
					subjectUserId: userId,
					permissionLevel: 'read',
					succeeded: 'User added with read permission',
					failed: 'Failed to add user',
				}),
			)
		},
		ClickedRemoveUser: ($, { aclId, subjectUserId }) => {
			const actions = $.model.sharingActions
			if (actions === null) {
				return $.model
			}
			return $.evolve({}).run(
				PersistUserPermission.make({
					actions,
					taskId: $.props.taskId,
					subjectUserId,
					permissionLevel: null,
					existingAclId: aclId,
					succeeded: 'User permission removed',
					failed: 'Failed to remove user',
				}),
			)
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('current-user-id', [], () =>
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => PermissionsDialogMessage.ChangedCurrentUserId({ userId })),
			),
		),
		Subscription.make(
			'sharing-actions',
			sharingActionsStream().pipe(
				Stream.map((actions) => PermissionsDialogMessage.ChangedSharingActions({ actions })),
			),
		),
		Subscription.make(
			'members',
			orgMembersStream().pipe(
				Stream.map(({ membersMap }) =>
					PermissionsDialogMessage.ChangedMembers({ members: Array.from(membersMap.values()) }),
				),
			),
		),
		// Query org ACL for this task
		Subscription.make('org-acl', [props.taskId], ([taskId]) =>
			syncLiveQueryStream((q, { taskOrganizationAclsCollection }) =>
				q.from({ acls: taskOrganizationAclsCollection }).where(({ acls }) => eq(acls.task_id, taskId)),
			).pipe(
				Stream.map((read) => {
					const acl = read.data?.[0]
					return PermissionsDialogMessage.ChangedOrgAcl({
						acl: acl === undefined ? null : { id: acl.id, permissionLevel: acl.permission_level },
					})
				}),
			),
		),
		// Query user ACLs for this task
		Subscription.make('user-acls', [props.taskId], ([taskId]) =>
			syncLiveQueryStream((q, { taskUserAclsCollection }) =>
				q.from({ acls: taskUserAclsCollection }).where(({ acls }) => eq(acls.task_id, taskId)),
			).pipe(
				Stream.map((read) =>
					PermissionsDialogMessage.ChangedUserAcls({
						acls: (read.data ?? []).map((acl) => ({
							id: acl.id,
							subjectUserId: acl.subject_user_id,
							permissionLevel: acl.permission_level,
						})),
					}),
				),
			),
		),
	],
	view: (h, model) => {
		const { userAcls } = model
		const orgPermissionLevel = model.orgAcl?.permissionLevel || 'read'
		const membersMap = new Map(model.members.map((member) => [member.id, member]))

		// Filter out users who already have ACLs and the current user
		const usersWithAcls = new Set(userAcls.map((acl) => acl.subjectUserId))
		const availableUsers = model.members.filter(
			(member) => member.id !== model.currentUserId && !usersWithAcls.has(member.id),
		)

		const orgAccess: Content = Select(h, {
			key: 'org-access',
			props: {
				items: PERMISSION_ITEMS,
				value: orgPermissionLevel,
				placeholder: 'Select organization access level',
			},
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => PermissionsDialogMessage.PickedOrgPermission({ value }),
			},
			view: (select) =>
				h.div.class('space-y-3').children(
					Label(h, { class: 'text-sm font-medium' }).children('Organization Access'),
					SelectContent(h, select, {
						children: PERMISSION_ITEMS.map((item) =>
							SelectItem(h, select, { value: item.value, children: [item.label] }),
						),
					}),
					SelectTrigger(h, select, { class: 'w-full', children: [SelectValue(h, select)] }),
					h.p
						.class('text-xs text-muted-foreground')
						.children(
							orgPermissionLevel === 'read' && 'All organization members can view this task',
							orgPermissionLevel === 'edit' && 'All organization members can view and create sessions',
						),
				),
		})

		const userRow = (acl: (typeof userAcls)[number]): Content => {
			const member = membersMap.get(acl.subjectUserId)
			const fullName = member && [member.firstName, member.lastName].filter(Boolean).join(' ')
			const displayName = fullName || member?.email || acl.subjectUserId.slice(0, 8)
			const initials = member ? getUserInitials(member.firstName, member.lastName, member.email) : '?'

			return h.div
				.class('flex items-center justify-between gap-2 p-2 border rounded-none')
				.key(acl.id)
				.children(
					h.div.class('flex items-center gap-2 min-w-0 flex-1').children(
						Avatar(h, {
							key: acl.id,
							props: { src: member?.profilePictureUrl ?? '' },
							view: (avatar) =>
								AvatarRoot(h, avatar, { class: 'h-6 w-6 shrink-0' }).children(
									AvatarImage(h, avatar, { alt: displayName }),
									AvatarFallback(h, avatar, { class: 'text-xs' })?.children(initials),
								),
						}),
						h.span.class('text-sm truncate').children(displayName),
					),
					Select(h, {
						key: acl.id,
						props: { items: PERMISSION_ITEMS, value: acl.permissionLevel },
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => undefined,
							Picked: ({ value }) =>
								PermissionsDialogMessage.PickedUserPermission({
									aclId: acl.id,
									subjectUserId: acl.subjectUserId,
									value,
								}),
						},
						view: (select) =>
							h.div.class('flex items-center gap-2').children(
								SelectContent(h, select, {
									children: PERMISSION_ITEMS.map((item) =>
										SelectItem(h, select, { value: item.value, children: [item.label] }),
									),
								}),
								SelectTrigger(h, select, { class: 'w-24', children: [SelectValue(h, select)] }),
								Button(h, {
									variant: 'ghost',
									size: 'icon',
									class: 'h-8 w-8 text-muted-foreground hover:text-destructive',
								})
									.attr('aria-label', 'Remove user')
									.on('click', () =>
										PermissionsDialogMessage.ClickedRemoveUser({
											aclId: acl.id,
											subjectUserId: acl.subjectUserId,
										}),
									)
									.children(Icon(h, 'Trash2', Trash2, { class: 'h-4 w-4' })),
							),
					}),
				)
		}

		const userPermissions: Content = h.div.class('space-y-3').children(
			Label(h, { class: 'text-sm font-medium' }).children('User Permissions'),
			userAcls.length > 0
				? h.div.class('space-y-2').children(userAcls.map(userRow))
				: h.p.class('text-sm text-muted-foreground').children('No individual user permissions set'),
			availableUsers.length > 0
				? UserSelector(h, {
						props: { users: availableUsers },
						onEmit: { Picked: ({ userId }) => PermissionsDialogMessage.PickedUserToAdd({ userId }) },
					})
				: userAcls.length > 0 &&
						h.p
							.class('text-xs text-muted-foreground')
							.children('All organization members have been granted permissions'),
		)

		return Dialog(h, {
			props: { open: h.props.isOpen },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => PermissionsDialogMessage.RequestedCloseDialog(),
			},
			view: (dialog) => {
				const header: Content = DialogHeader(h).children(
					DialogTitle(h, dialog, { class: 'flex items-center gap-2' }).children(
						Icon(h, 'Settings', Settings, { class: 'h-5 w-5' }),
						'Manage Permissions',
					),
					DialogDescription(h, dialog).children('Control who can view and edit this task'),
				)
				// DialogContent's popup parts are typed with an open requirement; closing it here keeps the component mountable.
				const content: Content | undefined = DialogContent(h, dialog, {
					class: 'sm:max-w-lg',
					children: [header, h.div.class('space-y-6').children(orgAccess, userPermissions)],
				})
				return content ?? h.text('')
			},
		})
	},
})
