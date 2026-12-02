import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { eq } from '@tanstack/db'
import { Stream } from 'effect'
import { toast } from 'sonner'

import type { ArtifactCommentsCollection } from '@/collections/electric/artifact-comments'
import { getArtifactDeliveryCapability } from '@/components/comment-delivery/useArtifactDeliveryCapability'
import { sameCapability, sessionRowStream } from '@/components/comment-delivery/useSessionDeliveryCapability.ui'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { pathParamStream } from '@/effect-ui/router.ui'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { taskPermissionsStream } from '@/hooks/useTaskPermissions.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'

import type { ArtifactReview } from './ArtifactViewerV2.ui'
import { createArtifactCommentV2Actions } from './comments/commentActions'

// `useSyncedArtifactReview({ artifactId, taskId, resourceOwnerUserId })` as a Stream of the review it returned (schema: `opaque<ArtifactReview>()`).
// Key the Subscription on the three ids:
//   Subscription.make('review', [artifactId, taskId, resourceOwnerUserId], ([artifactId, taskId, resourceOwnerUserId]) =>
//     syncedArtifactReviewStream({ artifactId, taskId, resourceOwnerUserId }).pipe(Stream.map(ChangedReview)))
// `onInspectGuestIdentity` runs `inspectGuestIdentity`, as the hook's callback did.

// The hook's `useParams({ strict: false, select })` and `useArtifactDeliveryCapability`: a session outside the task copies.
const artifactDeliveryCapabilityStream = (taskId: string) =>
	pathParamStream('sessionId').pipe(
		Stream.changes,
		Stream.switchMap((sessionId) =>
			sessionRowStream(sessionId).pipe(
				Stream.map((session) => getArtifactDeliveryCapability(session, taskId)),
				Stream.changesWith(sameCapability),
			),
		),
	)

// The WRITE port: the optimistic create/delete actions, rebuilt only when the collection, the client or the confirm function change.
const persistenceStream = () =>
	Stream.zipLatestAll(bridgeStream(SyncBridge), bridgeStream(SyncInternalBridge), bridgeStream(ApiBridge)).pipe(
		Stream.filter(
			(
				bridges,
			): bridges is [NonNullable<(typeof bridges)[0]>, NonNullable<(typeof bridges)[1]>, (typeof bridges)[2]] =>
				bridges[0] !== null && bridges[1] !== null,
		),
		Stream.map(([sync, syncInternal, api]) =>
			createArtifactCommentV2Actions(
				// SAFETY: the sync context's artifact comments collection is the one the actions write to.
				sync.artifactCommentsCollection as ArtifactCommentsCollection,
				{ comments: api.client.comments },
				syncInternal.confirmTx.artifactComments,
			),
		),
	)

// The READ port: the artifact's raw rows; the controller runs the projection.
const commentRowsStream = (artifactId: string) =>
	syncLiveQueryStream((q, { artifactCommentsCollection }) =>
		q.from({ comments: artifactCommentsCollection }).where(({ comments }) => eq(comments.artifact_id, artifactId)),
	)

const authorsStream = () =>
	orgMembersStream().pipe(
		Stream.map(({ membersMap }) => {
			const map = new Map<string, { displayName?: string; avatarUrl?: string }>()
			for (const [id, member] of membersMap) {
				map.set(id, {
					displayName: [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email,
					avatarUrl: member.profilePictureUrl,
				})
			}
			return map
		}),
	)

export async function inspectGuestIdentity(commentId: string): Promise<void> {
	try {
		const identity = await readApi().client.comments.publicCommentGuestIdentity({ commentId })
		toast.info(identity.email ? `${identity.name} · ${identity.email}` : `${identity.name} · Email not provided`)
	} catch {
		toast.error('Could not load guest details. Try again.')
	}
}

export const syncedArtifactReviewStream = (input: {
	readonly artifactId: string
	readonly taskId: string
	readonly resourceOwnerUserId: string
}): Stream.Stream<ArtifactReview> => {
	const { artifactId, taskId, resourceOwnerUserId } = input
	return Stream.zipLatestAll(
		commentRowsStream(artifactId),
		authorsStream(),
		persistenceStream(),
		artifactDeliveryCapabilityStream(taskId),
		userInfoStream().pipe(
			Stream.switchMap((user) =>
				taskPermissionsStream({ id: taskId, resource_owner_user_id: resourceOwnerUserId }, user.userId).pipe(
					Stream.map((permissions) => ({ user, permissions })),
				),
			),
		),
	).pipe(
		Stream.map(
			([comments, authors, persistence, capability, { user, permissions }]): ArtifactReview => ({
				// SAFETY: the query selects whole artifact comment rows.
				rows: (comments.data ?? []) as ArtifactComment[],
				authors,
				commentsReady: comments.isReady,
				persistence,
				identity: { taskId, resourceOwnerUserId, organizationId: user.dbOrganizationId, userId: user.userId },
				canModeratePublicComments: permissions.canEditTask,
				onInspectGuestIdentity: (commentId) => void inspectGuestIdentity(commentId),
				delivery: { capability, resolveBatch: persistence.resolveBatch },
			}),
		),
	)
}
