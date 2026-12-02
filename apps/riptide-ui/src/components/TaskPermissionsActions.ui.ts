import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Effect, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { type CommandPaletteAction, registerOrUpdate, unregister } from '@/hooks/useCommandPaletteAction.ui'
import { commandPaletteActionToken } from '@/hooks/useCommandPaletteAction.ui'
import { type SharingActions, sharingActionsStream } from '@/hooks/useSharingActions.ui'

import { PermissionsDialog } from './PermissionsDialog.ui'

const ALLOW_ORG_EDIT_ID = 'allow-org-edit-task'
const MANAGE_PERMISSIONS_ID = 'manage-task-permissions'

export const TaskPermissionsActionsProps = Schema.Struct({ taskId: Schema.String })

const TaskPermissionsActionsMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedTaskOwner: { ownerId: Schema.NullOr(Schema.String) },
	ChangedOrgAcl: { aclId: Schema.NullOr(Schema.String), permissionLevel: Schema.NullOr(Schema.String) },
	ChangedSharingActions: { actions: Schema.NullOr(opaque<SharingActions>()) },
	SelectedAllowOrgEdit: {},
	SelectedManagePermissions: {},
	RequestedCloseDialog: {},
})

// Same mutation as PermissionsDialog's org-access select set to "edit".
const AllowOrgEdit = Command.make(
	'app/task-permissions-actions/AllowOrgEdit',
	{
		args: {
			actions: opaque<SharingActions>(),
			taskId: Schema.String,
			existingAclId: Schema.optional(Schema.String),
		},
	},
	({ actions, taskId, existingAclId }) =>
		Effect.tryPromise(
			() => actions.updateOrgSharing({ taskId, permissionLevel: 'edit', existingAclId }).isPersisted.promise,
		).pipe(
			Effect.matchEffect({
				onSuccess: () => Effect.sync(() => toast.success('Organization access set to edit')),
				onFailure: () => Effect.sync(() => toast.error('Failed to update organization access')),
			}),
			Effect.as(Component.noop),
		),
)

// `useCommandPaletteAction`'s registration while the action is enabled; choosing the entry in the palette sends `selected`.
// The hook's `onSelect` closures read the latest render, so the port reads the Model in `update` instead.
const paletteSelectionStream = <Msg>(
	token: symbol,
	action: Omit<CommandPaletteAction, 'onSelect'>,
	selected: Msg,
): Stream.Stream<Msg> =>
	Stream.callback<Msg>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				registerOrUpdate(token, { ...action, onSelect: () => Queue.offerUnsafe(queue, selected) })
				return () => unregister(token, action.id)
			}),
			(stop) => Effect.sync(stop),
		),
	)

// Self-contained command palette registrant + dialog host for task permission actions: "Allow Org Members to Edit this
// Task" (sets the org ACL to edit) and "Manage Task Permissions" (opens the PermissionsDialog it renders).
// Owner-gated via its own live queries, so it can be dropped onto any page with a task in scope.
// The palette entries carry no icon: the registry's `icon` is a React component.
// Draw it as `TaskPermissionsActions(h, { props: { taskId } })`.
export const TaskPermissionsActions = Html.component({
	name: 'TaskPermissionsActions',
	props: TaskPermissionsActionsProps,
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		ownerId: Schema.NullOr(Schema.String),
		orgAclId: Schema.NullOr(Schema.String),
		orgPermissionLevel: Schema.NullOr(Schema.String),
		sharingActions: Schema.NullOr(opaque<SharingActions>()),
		dialogOpen: Schema.Boolean,
		allowOrgEditToken: opaque<symbol>(),
		managePermissionsToken: opaque<symbol>(),
	}),
	message: TaskPermissionsActionsMessage,
	restore: false,
}).make({
	init: () => ({
		userId: null,
		ownerId: null,
		orgAclId: null,
		orgPermissionLevel: null,
		sharingActions: null,
		dialogOpen: false,
		allowOrgEditToken: commandPaletteActionToken(ALLOW_ORG_EDIT_ID),
		managePermissionsToken: commandPaletteActionToken(MANAGE_PERMISSIONS_ID),
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedTaskOwner: ($, { ownerId }) => $.evolve({ ownerId }),
		ChangedOrgAcl: ($, { aclId, permissionLevel }) =>
			$.evolve({ orgAclId: aclId, orgPermissionLevel: permissionLevel }),
		ChangedSharingActions: ($, { actions }) => $.evolve({ sharingActions: actions }),
		SelectedAllowOrgEdit: ($) => {
			const actions = $.model.sharingActions
			if (actions === null) {
				return $.model
			}
			return $.evolve({}).run(
				AllowOrgEdit.make({
					actions,
					taskId: $.props.taskId,
					existingAclId: $.model.orgAclId ?? undefined,
				}),
			)
		},
		SelectedManagePermissions: ($) => $.evolve({ dialogOpen: true }),
		RequestedCloseDialog: ($) => $.evolve({ dialogOpen: false }),
	},
	subscriptions: ({ props, model }) => {
		const isOwner = Boolean(model.userId && model.ownerId === model.userId)
		const orgHasEdit = model.orgPermissionLevel === 'edit'
		return [
			Subscription.make(
				'user',
				bridgeStream(AuthBridge).pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => TaskPermissionsActionsMessage.ChangedUserId({ userId })),
				),
			),
			Subscription.make(
				'sharing-actions',
				sharingActionsStream().pipe(
					Stream.map((actions) => TaskPermissionsActionsMessage.ChangedSharingActions({ actions })),
				),
			),
			Subscription.make('task', [props.taskId], ([taskId]) =>
				syncLiveQueryStream((q, { tasksCollection }) =>
					q.from({ tasks: tasksCollection }).where(({ tasks }) => eq(tasks.id, taskId)),
				).pipe(
					Stream.map((read) =>
						TaskPermissionsActionsMessage.ChangedTaskOwner({
							ownerId: read.data?.[0]?.resource_owner_user_id ?? null,
						}),
					),
				),
			),
			Subscription.make('org-acl', [props.taskId], ([taskId]) =>
				syncLiveQueryStream((q, { taskOrganizationAclsCollection }) =>
					q.from({ acls: taskOrganizationAclsCollection }).where(({ acls }) => eq(acls.task_id, taskId)),
				).pipe(
					Stream.map((read) =>
						TaskPermissionsActionsMessage.ChangedOrgAcl({
							aclId: read.data?.[0]?.id ?? null,
							permissionLevel: read.data?.[0]?.permission_level ?? null,
						}),
					),
				),
			),
			isOwner &&
				!orgHasEdit &&
				Subscription.make(
					'allow-org-edit',
					paletteSelectionStream(
						model.allowOrgEditToken,
						{ id: ALLOW_ORG_EDIT_ID, label: 'Allow Org Members to Edit this Task', enabled: true },
						TaskPermissionsActionsMessage.SelectedAllowOrgEdit(),
					),
				),
			isOwner &&
				Subscription.make(
					'manage-permissions',
					paletteSelectionStream(
						model.managePermissionsToken,
						{ id: MANAGE_PERMISSIONS_ID, label: 'Manage Task Permissions', enabled: true },
						TaskPermissionsActionsMessage.SelectedManagePermissions(),
					),
				),
		]
	},
	view: (h, model) => {
		const isOwner = Boolean(model.userId && model.ownerId === model.userId)
		if (!isOwner) {
			return h.text('')
		}
		return PermissionsDialog(h, {
			props: { taskId: h.props.taskId, isOpen: model.dialogOpen },
			onEmit: { RequestedClose: () => TaskPermissionsActionsMessage.RequestedCloseDialog() },
		})
	},
})
