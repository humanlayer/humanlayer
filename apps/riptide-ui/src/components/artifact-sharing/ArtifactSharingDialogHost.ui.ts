import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ARTIFACT_PUBLIC_PERMISSIONS, effectivePublicPermission } from '@humanlayer/db/artifact-public-permission'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import {
	type ArtifactSharingDialogSource,
	type ArtifactSharingDialogTarget,
	useArtifactSharingDialogStore,
} from '@/hooks/stores/artifactSharingDialogStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { optimisticMutation } from '@/hooks/useOptimisticMutation.ui'
import { type SharingActions, sharingActionsStream } from '@/hooks/useSharingActions.ui'
import { taskOrgAclsStream, taskPermissionsOf, taskUserAclsStream } from '@/hooks/useTaskPermissions.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import { copyAsyncTextToClipboard } from '@/lib/clipboard'
import { getArtifactSharingUrl } from '@/utils/artifact-links'

import { trackArtifactPublicAccessChanged, trackArtifactShareLinkCopied } from './artifact-sharing-analytics'
import { ArtifactSharingDialog } from './ArtifactSharingDialog.ui'

const toastOptions = { duration: 3000, closeButton: true } as const

const DEFAULT_ORGANIZATION_NAME = 'your organization'

const Permission = Schema.Literals(ARTIFACT_PUBLIC_PERMISSIONS)

const ActorRelationship = Schema.Literals(['owner', 'task_editor'])

const OrgAcl = Schema.Struct({ permission_level: Schema.String })

const UserAcl = Schema.Struct({ permission_level: Schema.String, subject_user_id: Schema.String })

const Task = Schema.Struct({ id: Schema.String, resource_owner_user_id: Schema.String })

// The artifact's metadata row, as the live query gave it (rows are interfaces with no Schema).
const artifactStream = (artifactId: string | null) =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
		artifactId === null
			? undefined
			: q.from({ artifact: artifactsMetadataCollection }).where(({ artifact }) => eq(artifact.id, artifactId)),
	).pipe(Stream.map((read) => read.data?.[0] ?? null))

type ArtifactRow = NonNullable<Stream.Success<ReturnType<typeof artifactStream>>>

const taskStream = (taskId: string | null) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		taskId === null ? undefined : q.from({ task: tasksCollection }).where(({ task }) => eq(task.id, taskId)),
	).pipe(
		Stream.map((read) => {
			const task = read.data?.[0]
			return task === undefined ? null : { id: task.id, resource_owner_user_id: task.resource_owner_user_id }
		}),
	)

type OrgAclRow = typeof OrgAcl.Type
type UserAclRow = typeof UserAcl.Type

const NO_ORG_ACLS: OrgAclRow[] = []
const NO_USER_ACLS: UserAclRow[] = []

// A collection of the sync context the Subscription captures: restart it when the context changes, as the hook did.
const orgAclsStreamOf = (taskId: string | null): Stream.Stream<OrgAclRow[]> =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap((sync): Stream.Stream<OrgAclRow[]> => {
			if (sync === null) {
				return Stream.make(NO_ORG_ACLS)
			}
			return taskOrgAclsStream(sync.taskOrganizationAclsCollection, taskId ?? undefined).pipe(
				Stream.map((read) => (read.data ?? []).map((acl) => ({ permission_level: acl.permission_level }))),
			)
		}),
	)

const userAclsStreamOf = (taskId: string | null, userId: string | null): Stream.Stream<UserAclRow[]> =>
	bridgeStream(SyncBridge).pipe(
		Stream.switchMap((sync): Stream.Stream<UserAclRow[]> => {
			if (sync === null) {
				return Stream.make(NO_USER_ACLS)
			}
			return taskUserAclsStream(sync.taskUserAclsCollection, taskId ?? undefined, userId ?? undefined).pipe(
				Stream.map((read) =>
					(read.data ?? []).map((acl) => ({
						permission_level: acl.permission_level,
						subject_user_id: acl.subject_user_id,
					})),
				),
			)
		}),
	)

// `useQuery(organizations.list)`: the signed-in organization's name, once the list has it.
const organizationNameStream = () =>
	bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => auth.organizationId ?? null),
		Stream.changes,
		Stream.switchMap((organizationId) =>
			apiQueryStream(({ queryClient }) =>
				queryClient.auth.user.organizations.list.queryOptions({ enabled: !!organizationId }),
			).pipe(
				Stream.map(
					(query) =>
						query.data?.organizations.find((organization) => organization.organizationId === organizationId)
							?.organizationName ?? DEFAULT_ORGANIZATION_NAME,
				),
			),
		),
	)

const ArtifactSharingDialogHostMessage = UiSchema.TaggedEnum({
	ChangedDialogStore: { target: Schema.NullOr(opaque<ArtifactSharingDialogTarget>()), open: Schema.Boolean },
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedOrganizationName: { organizationName: Schema.String },
	ChangedPublicSharingEnabled: { enabled: Schema.Boolean },
	ChangedSharingActions: { actions: Schema.NullOr(opaque<SharingActions>()) },
	ChangedArtifact: { artifact: Schema.NullOr(opaque<ArtifactRow>()) },
	ChangedTask: { task: Schema.NullOr(Task) },
	ChangedOrgAcls: { acls: Schema.Array(OrgAcl) },
	ChangedUserAcls: { acls: Schema.Array(UserAcl) },
	RequestedCloseDialog: {},
	RequestedPermission: { permission: Permission },
	RequestedCopyLink: {},
	SucceededChangePermission: {},
	FailedChangePermission: {},
})

const ChangePermission = Command.make(
	'app/artifact-sharing/ChangePermission',
	{
		args: {
			actions: opaque<SharingActions>(),
			artifactId: Schema.String,
			previousPermission: Permission,
			permission: Permission,
			actorRelationship: ActorRelationship,
		},
	},
	({ actions, artifactId, previousPermission, permission, actorRelationship }) =>
		optimisticMutation(actions.updateArtifactSharing, { artifactId, permission }).pipe(
			Effect.match({
				onSuccess: () => {
					trackArtifactPublicAccessChanged({
						artifactId,
						previousPermission,
						newPermission: permission,
						actorRelationship,
					})
					return ArtifactSharingDialogHostMessage.SucceededChangePermission()
				},
				onFailure: () => {
					toast.error('Could not change public access. Your previous setting was restored.', toastOptions)
					return ArtifactSharingDialogHostMessage.FailedChangePermission()
				},
			}),
		),
)

const CopyLink = Command.make(
	'app/artifact-sharing/CopyLink',
	{
		args: {
			taskId: Schema.String,
			artifactId: Schema.String,
			source: opaque<ArtifactSharingDialogSource>(),
			permission: Permission,
			shareKey: Schema.NullOr(Schema.String),
		},
	},
	({ taskId, artifactId, source, permission, shareKey }) => {
		const linkType = permission === 'off' ? 'authenticated' : 'public'
		const url = getArtifactSharingUrl(taskId, artifactId, permission, shareKey)
		if (!url) {
			return Effect.succeed(Component.noop)
		}
		return Effect.tryPromise(async () => {
			await copyAsyncTextToClipboard(Promise.resolve(url))
			trackArtifactShareLinkCopied({ artifactId, source, linkType, publicPermission: permission })
			toast.success('Link copied', toastOptions)
		}).pipe(
			Effect.catch(() =>
				Effect.sync(() => {
					toast.error('Could not copy link. Copy it again.', toastOptions)
				}),
			),
			Effect.as(Component.noop),
		)
	},
)

const SetDialogOpen = Command.make(
	'app/artifact-sharing/SetDialogOpen',
	{ args: { open: Schema.Boolean } },
	({ open }) =>
		Effect.sync(() => {
			useArtifactSharingDialogStore.getState().setOpen(open)
			return Component.noop
		}),
)

const ArtifactSharingDialogHostModel = Schema.Struct({
	target: Schema.NullOr(opaque<ArtifactSharingDialogTarget>()),
	open: Schema.Boolean,
	userId: Schema.NullOr(Schema.String),
	organizationName: Schema.String,
	publicSharingEnabled: Schema.Boolean,
	sharingActions: Schema.NullOr(opaque<SharingActions>()),
	artifact: Schema.NullOr(opaque<ArtifactRow>()),
	task: Schema.NullOr(Task),
	orgAcls: Schema.Array(OrgAcl),
	userAcls: Schema.Array(UserAcl),
	isPending: Schema.Boolean,
})

type HostModel = typeof ArtifactSharingDialogHostModel.Type

// What the host reads off its Model once there is a target and an artifact for it; null renders nothing.
const sharingOf = (model: HostModel) => {
	const { target, artifact } = model
	if (target === null || artifact === null) {
		return null
	}
	const taskId = artifact.task_id
	const permission = effectivePublicPermission(artifact, { publicLinksAllowed: model.publicSharingEnabled })
	const canCopy = permission === 'off' ? taskId !== null && taskId !== undefined : artifact.share_key !== null
	const taskPermissions = taskPermissionsOf(
		model.task ?? undefined,
		model.userId ?? undefined,
		model.orgAcls,
		model.userAcls,
	)
	return { target, artifact, taskId, permission, canCopy, taskPermissions }
}

// The one sharing dialog of the app: it follows the artifact-sharing store, so it takes no props and sends no events.
// Draw it once, near the root: `ArtifactSharingDialogHost(h)`.
export const ArtifactSharingDialogHost = Html.component({
	name: 'ArtifactSharingDialogHost',
	props: Schema.Struct({}),
	model: ArtifactSharingDialogHostModel,
	message: ArtifactSharingDialogHostMessage,
}).make({
	init: () => ({
		target: useArtifactSharingDialogStore.getState().target,
		open: useArtifactSharingDialogStore.getState().open,
		userId: null,
		organizationName: DEFAULT_ORGANIZATION_NAME,
		publicSharingEnabled: useSettingsStore.getState().orgSettings.enableCreatingPubliclyShareableLinks,
		sharingActions: null,
		artifact: null,
		task: null,
		orgAcls: [],
		userAcls: [],
		isPending: false,
	}),
	update: {
		ChangedDialogStore: ($, { target, open }) => $.evolve({ target, open }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedOrganizationName: ($, { organizationName }) => $.evolve({ organizationName }),
		ChangedPublicSharingEnabled: ($, { enabled }) => $.evolve({ publicSharingEnabled: enabled }),
		ChangedSharingActions: ($, { actions }) => $.evolve({ sharingActions: actions }),
		ChangedArtifact: ($, { artifact }) => $.evolve({ artifact }),
		ChangedTask: ($, { task }) => $.evolve({ task }),
		ChangedOrgAcls: ($, { acls }) => $.evolve({ orgAcls: acls }),
		ChangedUserAcls: ($, { acls }) => $.evolve({ userAcls: acls }),
		RequestedCloseDialog: ($) => $.evolve({}).run(SetDialogOpen.make({ open: false })),
		RequestedPermission: ($, { permission: nextPermission }) => {
			const sharing = sharingOf($.model)
			const { sharingActions } = $.model
			if (sharing === null || nextPermission === sharing.permission || $.model.isPending) {
				return $.model
			}
			// The hook's mutation always had the actions: without them there is nothing to run.
			if (sharingActions === null) {
				return $.model
			}
			return $.evolve({ isPending: true }).run(
				ChangePermission.make({
					actions: sharingActions,
					artifactId: sharing.artifact.id,
					previousPermission: sharing.permission,
					permission: nextPermission,
					actorRelationship: sharing.taskPermissions.isOwner ? 'owner' : 'task_editor',
				}),
			)
		},
		RequestedCopyLink: ($) => {
			const sharing = sharingOf($.model)
			if (sharing === null || !sharing.taskId) {
				return $.model
			}
			return $.evolve({}).run(
				CopyLink.make({
					taskId: sharing.taskId,
					artifactId: sharing.artifact.id,
					source: sharing.target.source,
					permission: sharing.permission,
					shareKey: sharing.artifact.share_key,
				}),
			)
		},
		SucceededChangePermission: ($) => $.evolve({ isPending: false }),
		FailedChangePermission: ($) => $.evolve({ isPending: false }),
	},
	subscriptions: ({ model }) => {
		const artifactId = model.target?.artifactId ?? null
		const taskId = model.artifact?.task_id ?? null
		const taskRowId = model.task?.id ?? null
		return [
			Subscription.make(
				'dialog-store',
				zustandStream(useArtifactSharingDialogStore).pipe(
					Stream.map((state) =>
						ArtifactSharingDialogHostMessage.ChangedDialogStore({ target: state.target, open: state.open }),
					),
				),
			),
			Subscription.make(
				'user-id',
				userInfoStream().pipe(
					Stream.map((info) => info.userId ?? null),
					Stream.changes,
					Stream.map((userId) => ArtifactSharingDialogHostMessage.ChangedUserId({ userId })),
				),
			),
			Subscription.make(
				'organization-name',
				organizationNameStream().pipe(
					Stream.changes,
					Stream.map((organizationName) =>
						ArtifactSharingDialogHostMessage.ChangedOrganizationName({ organizationName }),
					),
				),
			),
			Subscription.make(
				'public-sharing',
				zustandStream(useSettingsStore, (state) => state.orgSettings.enableCreatingPubliclyShareableLinks).pipe(
					Stream.map((enabled) => ArtifactSharingDialogHostMessage.ChangedPublicSharingEnabled({ enabled })),
				),
			),
			Subscription.make(
				'sharing-actions',
				sharingActionsStream().pipe(
					Stream.map((actions) => ArtifactSharingDialogHostMessage.ChangedSharingActions({ actions })),
				),
			),
			Subscription.make('artifact', [artifactId], ([artifactId]) =>
				artifactStream(artifactId).pipe(
					Stream.map((artifact) => ArtifactSharingDialogHostMessage.ChangedArtifact({ artifact })),
				),
			),
			Subscription.make('task', [taskId], ([taskId]) =>
				taskStream(taskId).pipe(Stream.map((task) => ArtifactSharingDialogHostMessage.ChangedTask({ task }))),
			),
			// The hook's queries ran once the task row had synced.
			Subscription.make('org-acls', [taskRowId], ([taskRowId]) =>
				orgAclsStreamOf(taskRowId).pipe(
					Stream.map((acls) => ArtifactSharingDialogHostMessage.ChangedOrgAcls({ acls })),
				),
			),
			Subscription.make('user-acls', [taskRowId, model.userId], ([taskRowId, userId]) =>
				userAclsStreamOf(taskRowId, userId).pipe(
					Stream.map((acls) => ArtifactSharingDialogHostMessage.ChangedUserAcls({ acls })),
				),
			),
		]
	},
	view: (h, model) => {
		const sharing = sharingOf(model)
		if (sharing === null) {
			return h.text('')
		}
		const { artifact, permission, canCopy, taskPermissions } = sharing
		return ArtifactSharingDialog(h, {
			props: {
				open: model.open,
				fileName: artifact.file_name,
				organizationName: model.organizationName,
				permission,
				canEditPermission: taskPermissions.canEditTask,
				publicSharingEnabled: model.publicSharingEnabled,
				isPending: model.isPending,
				canCopy,
			},
			onEmit: {
				RequestedClose: () => ArtifactSharingDialogHostMessage.RequestedCloseDialog(),
				RequestedPermission: ({ permission }) =>
					ArtifactSharingDialogHostMessage.RequestedPermission({ permission }),
				RequestedCopyLink: () => ArtifactSharingDialogHostMessage.RequestedCopyLink(),
			},
		})
	},
})
