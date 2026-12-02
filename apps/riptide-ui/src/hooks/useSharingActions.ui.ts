import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Stream } from 'effect'

import { createSharingActions } from '@/actions/sharing'
import type { SyncContextValue, SyncInternalContextValue } from '@/components/providers/SyncProvider.ui'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import type { RiptideApiClient } from '@/orpc/client'

export type SharingActions = ReturnType<typeof createSharingActions>

interface SharingDeps {
	readonly sync: SyncContextValue
	readonly confirmTx: SyncInternalContextValue['confirmTx']
	readonly client: RiptideApiClient
	readonly dbUserId: string | undefined
	readonly dbOrganizationId: string | undefined
}

// The hook's `useMemo` dependencies.
const sameDeps = (left: SharingDeps, right: SharingDeps): boolean =>
	left.sync.taskOrganizationAclsCollection === right.sync.taskOrganizationAclsCollection &&
	left.sync.taskUserAclsCollection === right.sync.taskUserAclsCollection &&
	left.sync.tasksCollection === right.sync.tasksCollection &&
	left.sync.artifactsMetadataCollection === right.sync.artifactsMetadataCollection &&
	left.client === right.client &&
	left.dbUserId === right.dbUserId &&
	left.dbOrganizationId === right.dbOrganizationId &&
	left.confirmTx.taskOrganizationAcls === right.confirmTx.taskOrganizationAcls &&
	left.confirmTx.taskUserAcls === right.confirmTx.taskUserAcls &&
	left.confirmTx.artifactsMetadata === right.confirmTx.artifactsMetadata

const sharingActionsOf = ({ sync, confirmTx, client, dbUserId, dbOrganizationId }: SharingDeps): SharingActions =>
	createSharingActions(
		sync.taskOrganizationAclsCollection,
		sync.taskUserAclsCollection,
		sync.tasksCollection,
		sync.artifactsMetadataCollection,
		{
			sharing: {
				organization: {
					update: (input) => client.sharing.organization.update(input),
				},
				user: {
					update: (input) => client.sharing.user.update(input),
				},
				artifact: {
					update: (input) => client.sharing.artifact.update(input),
				},
			},
		},
		dbUserId ?? '',
		dbOrganizationId ?? '',
		confirmTx.taskOrganizationAcls,
		confirmTx.taskUserAcls,
		confirmTx.artifactsMetadata,
	)

// `useSharingActions()` as a Stream of its value (Model field: `opaque<SharingActions | null>()`, initial `null`).
// It emits once the sync context is published, then again only when something the hook's `useMemo` depended on changed.
//   Subscription.make('sharingActions', sharingActionsStream().pipe(Stream.map((actions) => Message.ChangedActions({ actions }))))
// The actions are `createSharingActions`' optimistic actions: call them inside a Command's `Effect.sync` / `Effect.tryPromise`.
export const sharingActionsStream = (): Stream.Stream<SharingActions> =>
	Stream.zipLatestAll(
		bridgeStream(SyncBridge),
		bridgeStream(SyncInternalBridge),
		bridgeStream(ApiBridge),
		userInfoStream(),
	).pipe(
		Stream.map(([sync, internal, api, userInfo]) =>
			sync === null || internal === null
				? null
				: {
						sync,
						confirmTx: internal.confirmTx,
						client: api.client,
						dbUserId: userInfo.userId,
						dbOrganizationId: userInfo.dbOrganizationId,
					},
		),
		Stream.filter((deps): deps is SharingDeps => deps !== null),
		Stream.changesWith(sameDeps),
		Stream.map(sharingActionsOf),
	)
