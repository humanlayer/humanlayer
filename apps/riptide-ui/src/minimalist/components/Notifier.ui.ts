import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { DiffComment } from '@humanlayer/db/tables/diff-comments'
import type { Session, SessionStatus } from '@humanlayer/db/tables/sessions'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { and, eq, queryOnce } from '@tanstack/db'
import { Clock, Effect, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import type { SyncContextValue } from '@/components/providers/SyncProvider.ui'
import { AuthBridge, SyncBridge } from '@/effect-ui/bridge-keys'
import { navigate } from '@/effect-ui/router.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { memberFirstName } from '@/minimalist/lib/access.ui'
import { artifactName } from '@/minimalist/lib/artifacts'
import { alertSnippet, alertTitle, isNewComment } from '@/minimalist/lib/comment-alerts'
import { basename } from '@/minimalist/lib/format'
import { notifyAway } from '@/minimalist/lib/os-notifications'
import { sessionName } from '@/minimalist/lib/session-name'
import { openInTaskEffect } from '@/minimalist/lib/thread-panel.ui'

type Change<T> = { readonly type: string; readonly value: T; readonly previousValue?: T | undefined }

type CommentKind = 'document' | 'diff'

const silent = () => Component.noop

const eventLabel = (status: SessionStatus): string | undefined => {
	switch (status) {
		case 'needs_approval':
			return 'Needs approval'
		case 'ready_for_input':
			return 'Finished'
		case 'failed':
			return 'Failed'
		case 'lost':
			return 'Stalled'
		default:
			return undefined
	}
}

// Comments already alerted: Electric can replay rows as inserts after a reconnect, and a new subscription starts over.
// One copy for the page, so a replay after the Notifier is drawn again does not alert twice.
const alerted = new Set<string>()

// What `useSync()` keyed `Subscriptions` on: sync can swap a collection for another (a fallback to polling, a new
// organization), and a new key subscribes to the new one.
const collectionsKey = (sync: SyncContextValue | null): string | null =>
	sync === null
		? null
		: `${sync.sessionsCollection.id}:${sync.artifactCommentsCollection.id}:${sync.diffCommentsCollection.id}`

const sameCollections = (left: SyncContextValue | null, right: SyncContextValue | null) =>
	collectionsKey(left) === collectionsKey(right)

const NotifierMessage = UiSchema.TaggedEnum({
	ChangedCollections: { key: Schema.NullOr(Schema.String) },
})

const NotifierModel = Schema.Struct({ key: Schema.NullOr(Schema.String) })

const SubscriptionsMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedSessions: { changes: opaque<ReadonlyArray<Change<Session>>>() },
	ChangedArtifactComments: { changes: opaque<ReadonlyArray<Change<ArtifactComment>>>() },
	ChangedDiffComments: { changes: opaque<ReadonlyArray<Change<DiffComment>>>() },
})

type SubscriptionsMessage = typeof SubscriptionsMessage.Type

// The changes of the three collections, for as long as the Subscription is declared; a swapped collection resubscribes.
const collectionChangesStream = (): Stream.Stream<SubscriptionsMessage> =>
	bridgeStream(SyncBridge).pipe(
		Stream.changesWith(sameCollections),
		Stream.switchMap((sync) => {
			if (sync === null) {
				return Stream.empty
			}
			return Stream.callback<SubscriptionsMessage>((queue) =>
				Effect.acquireRelease(
					Effect.sync(() => [
						sync.sessionsCollection.subscribeChanges((changes) =>
							Queue.offerUnsafe(queue, SubscriptionsMessage.ChangedSessions({ changes })),
						),
						sync.artifactCommentsCollection.subscribeChanges((changes) =>
							Queue.offerUnsafe(
								queue,
								SubscriptionsMessage.ChangedArtifactComments({
									// SAFETY: the table type says a comment always has an author; the synced rows keep the nullable column, and only guests lack one.
									changes: changes as ReadonlyArray<Change<ArtifactComment>>,
								}),
							),
						),
						sync.diffCommentsCollection.subscribeChanges((changes) =>
							Queue.offerUnsafe(queue, SubscriptionsMessage.ChangedDiffComments({ changes })),
						),
					]),
					(subscriptions) =>
						Effect.sync(() => {
							for (const subscription of subscriptions) {
								subscription.unsubscribe()
							}
						}),
				),
			)
		}),
	)

const NotifySessionChanges = Command.make(
	'app/minimalist/NotifySessionChanges',
	{ args: { changes: opaque<ReadonlyArray<Change<Session>>>(), userId: Schema.UndefinedOr(Schema.String) } },
	({ changes, userId }) =>
		Effect.sync(() => {
			if (document.hasFocus()) {
				return silent()
			}
			const sync = readBridge(SyncBridge)
			for (const { type, value: session, previousValue: previous } of changes) {
				if (type !== 'update') {
					continue
				}
				const label = eventLabel(session.status)
				if (!label || previous?.status === session.status || session.created_by !== userId) {
					continue
				}
				const task = session.task_id ? sync?.tasksCollection.state.get(session.task_id) : undefined
				notifyAway(label, task?.name ?? sessionName(session, 'Session'), session.id, () => {
					const taskId = session.task_id
					void Effect.runFork(
						taskId
							? navigate({ to: '/tasks/$taskId', params: { taskId }, search: { session: session.id } })
							: navigate({ to: '/sessions/$sessionId', params: { sessionId: session.id } }),
					)
				})
			}
			return silent()
		}),
)

const authorOf = (comment: ArtifactComment | DiffComment, members: ReadonlyMap<string, OrgMember>): string => {
	if (!comment.created_by_user_id && 'anonymous_guest_name' in comment) {
		return comment.anonymous_guest_name || 'A guest'
	}
	return memberFirstName(members.get(comment.created_by_user_id))
}

// Rows these read may not have synced yet, so each asks for just what it needs.
const yours = (sync: SyncContextValue, comment: ArtifactComment | DiffComment, me: string) =>
	comment.resource_owner_user_id === me
		? Effect.succeed(true)
		: Effect.tryPromise(() =>
				queryOnce((q) =>
					q
						.from({ session: sync.sessionsCollection })
						.where(({ session }) =>
							and(eq(session.task_id, comment.task_id), eq(session.resource_owner_user_id, me)),
						)
						.findOne(),
				),
			).pipe(Effect.map((session) => session !== undefined))

// The file the title names (a reply sits on its thread's root), and the link Open follows.
const placeOf = (sync: SyncContextValue, kind: CommentKind, comment: ArtifactComment | DiffComment) =>
	Effect.tryPromise(async () => {
		if (kind === 'diff') {
			const rootId = comment.reply_to_comment_id ?? comment.id
			const root = await queryOnce((q) =>
				q
					.from({ root: sync.diffCommentsCollection })
					.where(({ root }) => eq(root.id, rootId))
					.findOne(),
			)
			const path = root?.anchor_json?.path
			return { file: path ? basename(path) : 'the diff', search: { diffCommentId: comment.id } }
		}
		// SAFETY: a comment of the `document` kind comes from the artifact comments collection.
		const { artifact_id } = comment as ArtifactComment
		const doc = await queryOnce((q) =>
			q
				.from({ doc: sync.artifactsMetadataCollection })
				.where(({ doc }) => eq(doc.id, artifact_id))
				.findOne(),
		)
		return {
			file: doc ? artifactName(doc.file_name) : 'a document',
			search: { artifactId: artifact_id, commentId: comment.id },
		}
	})

// In the app that's a toast with Open; in the background, a sound and an OS notification. The toast goes through Sonner,
// which `SonnerToastBridge` forwards to the minimalist toast.
const alertComment = (
	sync: SyncContextValue,
	kind: CommentKind,
	comment: ArtifactComment | DiffComment,
	me: string,
	members: ReadonlyMap<string, OrgMember>,
) =>
	Effect.gen(function* () {
		if (!(yield* yours(sync, comment, me))) {
			return
		}
		const { file, search } = yield* placeOf(sync, kind, comment)
		const title = alertTitle(comment, { me, name: authorOf(comment, members), file })
		const open = () => void Effect.runFork(openInTaskEffect(comment.task_id, search))
		if (document.hasFocus()) {
			toast(title, { action: { label: 'Open', onClick: open } })
		} else {
			notifyAway(title, alertSnippet(comment.content_text), `comments:${comment.task_id}`, open)
		}
	}).pipe(Effect.ignore)

const NotifyNewComments = Command.make(
	'app/minimalist/NotifyNewComments',
	{
		args: {
			kind: Schema.Literals(['document', 'diff']),
			changes: opaque<ReadonlyArray<Change<ArtifactComment | DiffComment>>>(),
			userId: Schema.UndefinedOr(Schema.String),
			openedAt: Schema.Number,
			members: opaque<ReadonlyMap<string, OrgMember>>(),
		},
	},
	({ kind, changes, userId, openedAt, members }) =>
		Effect.gen(function* () {
			const sync = readBridge(SyncBridge)
			if (!userId || sync === null) {
				return silent()
			}
			const now = yield* Clock.currentTimeMillis
			const fresh: Array<ArtifactComment | DiffComment> = []
			for (const { type, value: comment } of changes) {
				if (type !== 'insert' || alerted.has(comment.id)) {
					continue
				}
				if (!isNewComment(comment, { me: userId, openedAt, now })) {
					continue
				}
				alerted.add(comment.id)
				fresh.push(comment)
			}
			yield* Effect.forEach(fresh, (comment) => alertComment(sync, kind, comment, userId, members), {
				concurrency: 'unbounded',
				discard: true,
			})
			return silent()
		}),
)

const Subscriptions = Html.component({
	name: 'NotifierSubscriptions',
	props: Schema.Struct({}),
	model: Schema.Struct({
		userId: Schema.UndefinedOr(Schema.String),
		members: opaque<OrgMembersState>(),
		// Comments from before these collections started are history, not news; another organization's are too.
		openedAt: Schema.Number,
	}),
	message: SubscriptionsMessage,
	restore: false,
}).make({
	init: () => ({
		userId: undefined,
		members: { membersMap: new Map<string, OrgMember>(), isLoading: true },
		openedAt: Date.now(),
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedSessions: ($, { changes }) => $.run(NotifySessionChanges.make({ changes, userId: $.model.userId })),
		ChangedArtifactComments: ($, { changes }) =>
			$.run(
				NotifyNewComments.make({
					kind: 'document',
					changes,
					userId: $.model.userId,
					openedAt: $.model.openedAt,
					members: $.model.members.membersMap,
				}),
			),
		ChangedDiffComments: ($, { changes }) =>
			$.run(
				NotifyNewComments.make({
					kind: 'diff',
					changes,
					userId: $.model.userId,
					openedAt: $.model.openedAt,
					members: $.model.members.membersMap,
				}),
			),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id),
				Stream.changes,
				Stream.map((userId) => SubscriptionsMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make(
			'members',
			orgMembersStream().pipe(Stream.map((members) => SubscriptionsMessage.ChangedMembers({ members }))),
		),
		Subscription.make('collections', collectionChangesStream()),
	],
	view: (h) => h.text(''),
})

/**
 * Tells you when something needs you:
 * - your session finishes, fails or needs approval while the window is in the background (in the app, the sidebar
 *   dots cover that);
 * - a teammate or an agent comments on your document or diff. In the app that's a toast with Open; in the
 *   background, a sound and an OS notification.
 * It draws nothing. Toasts go through Sonner, which `SonnerToastBridge` forwards to the minimalist toast.
 *   Notifier(h, { props: {} })
 */
export const Notifier = Html.component({
	name: 'Notifier',
	props: Schema.Struct({}),
	model: NotifierModel,
	message: NotifierMessage,
	restore: false,
}).make({
	init: () => ({ key: null }),
	update: {
		ChangedCollections: ($, { key }) => $.evolve({ key }),
	},
	subscriptions: () => [
		Subscription.make(
			'collections-key',
			bridgeStream(SyncBridge).pipe(
				Stream.map(collectionsKey),
				Stream.changes,
				Stream.map((key) => NotifierMessage.ChangedCollections({ key })),
			),
		),
	],
	// A new key draws the subscriptions afresh, as the collections' ids did for the keyed React component.
	view: (h, { key }) => (key === null ? h.text('') : Subscriptions(h, { key, props: {} })),
})
