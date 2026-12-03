import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { CopyCommentText } from '@humanlayer/ui/components/comment-card.ui'
import type { CommentsBulkActionsDropdownProps as BulkActionsProps } from '@humanlayer/ui/components/comments-bulk-actions-dropdown.ui'
import {
	type CommentsBulkActionsState,
	CommentsBulkActionsDropdownView,
	commentsBulkActionOutcome,
} from '@humanlayer/ui/components/comments-bulk-actions-dropdown.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useSessionInputStore } from '@/hooks/stores/sessionInputStore'
import { resolveAllComments } from '@/hooks/useCommentActions.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'

type Threads = BulkActionsProps['threads']
type UserLookup = NonNullable<BulkActionsProps['userLookup']>

// `useWiredCommentsBulkActions`' comments: the artifact's rows of the sync collection, as the hook read them. Key the Subscription on `artifactId`.
//   Subscription.make('artifact-comments', [artifactId], ([id]) => artifactCommentsStream(id).pipe(Stream.map(toMessage)))
export const artifactCommentsStream = (artifactId: string): Stream.Stream<ArtifactComment[]> =>
	syncLiveQueryStream((q, { artifactCommentsCollection }) =>
		q.from({ comments: artifactCommentsCollection }).where(({ comments }) => eq(comments.artifact_id, artifactId)),
	).pipe(
		// SAFETY: the collection's rows are ArtifactComments, as the hook cast them.
		Stream.map((read) => (read.data ?? []) as ArtifactComment[]),
	)

// The hook's `userLookup` memo.
export const bulkActionsUserLookupOf = (membersMap: ReadonlyMap<string, OrgMember>): UserLookup => {
	const map = new Map<string, { displayName?: string }>()
	for (const [id, member] of membersMap) {
		map.set(id, {
			displayName: [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email,
		})
	}
	return map
}

// The hook's `unresolvedThreads` memo.
export const unresolvedThreadsOf = (allComments: ArtifactComment[]): Threads => {
	const activeComments = allComments.filter((c) => !c.is_deleted && !c.is_resolved)
	const rootComments = activeComments.filter((c) => !c.reply_to_comment_id)
	return rootComments.map((root) => {
		const replies = allComments.filter((c) => !c.is_deleted && c.reply_to_comment_id === root.id)
		return {
			markdownContext:
				root.commented_upon_block_text || root.previous_block_text || root.next_block_text
					? {
							previousMarkdown: root.previous_block_text,
							currentMarkdown: root.commented_upon_block_text,
							nextMarkdown: root.next_block_text,
						}
					: null,
			rootComment: {
				id: root.id,
				contentText: root.content_text,
				isResolved: root.is_resolved,
				createdByUserId: root.created_by_user_id,
			},
			replies: replies.map((r) => ({
				id: r.id,
				contentText: r.content_text,
				isResolved: r.is_resolved,
				createdByUserId: r.created_by_user_id,
			})),
		}
	})
}

// The hook's model, as the state `CommentsBulkActionsDropdownView` draws: `canAppend` is "the session input editor registered its append handler".
export const commentsBulkActionsStateOf = (threads: Threads, canAppend: boolean): CommentsBulkActionsState => ({
	threadCount: threads.length,
	canSendToAgent: canAppend,
	canResolveAll: true,
})

export const CommentsBulkActionsMessage = UiSchema.TaggedEnum({
	ChangedComments: { comments: opaque<ArtifactComment[]>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedCanAppend: { canAppend: Schema.Boolean },
	PickedAction: { action: Schema.Literals(['copy', 'send', 'send-and-resolve', 'resolve-all']) },
})

export const CommentsBulkActionsDropdownProps = Schema.Struct({
	artifactId: Schema.String,
	artifactFilename: Schema.optional(Schema.String),
	class: Schema.optional(Schema.String),
})

// `appendToEditor` as the session input store holds it now: the editor registers its handler there.
export const AppendToAgentInput = Command.make(
	'app/comments-bulk-actions/AppendToAgentInput',
	{ args: { text: Schema.String } },
	({ text }) =>
		Effect.sync(() => {
			useSessionInputStore.getState().appendToEditor?.(text)
		}).pipe(Effect.as(Component.noop)),
)

export const ResolveAllComments = Command.make(
	'app/comments-bulk-actions/ResolveAllComments',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) => resolveAllComments(artifactId).pipe(Effect.as(Component.noop)),
)

// The dropdown with bulk comment actions, wired to the artifact's comments, the org members and the session input.
// Draw it as `CommentsBulkActionsDropdown(h, { props: { artifactId, artifactFilename?, class? } })`.
// With no unresolved comments it draws the disabled button; otherwise the popup is drawn before the button, inside one `display: contents` element, the only root that holds both.
export const CommentsBulkActionsDropdown = Html.component({
	name: 'CommentsBulkActionsDropdown',
	props: CommentsBulkActionsDropdownProps,
	model: Schema.Struct({
		threads: opaque<Threads>(),
		userLookup: opaque<UserLookup>(),
		canAppend: Schema.Boolean,
	}),
	message: CommentsBulkActionsMessage,
}).make({
	init: () => ({
		threads: [],
		userLookup: new Map<string, { displayName?: string }>(),
		canAppend: useSessionInputStore.getState().appendToEditor !== null,
	}),
	update: {
		ChangedComments: ($, { comments }) => $.evolve({ threads: unresolvedThreadsOf(comments) }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ userLookup: bulkActionsUserLookupOf(members.membersMap) }),
		ChangedCanAppend: ($, { canAppend }) => $.evolve({ canAppend }),
		PickedAction: ($, { action }) => {
			const outcome = commentsBulkActionOutcome(action, {
				artifactFilename: $.props.artifactFilename,
				threads: $.model.threads,
				userLookup: $.model.userLookup,
			})
			const commands: Command.Command<Component.Noop, never>[] = []
			if (outcome.copy !== undefined) {
				commands.push(CopyCommentText.make({ text: outcome.copy }))
			}
			if (outcome.append !== undefined) {
				commands.push(AppendToAgentInput.make({ text: outcome.append }))
			}
			if (outcome.resolve) {
				commands.push(ResolveAllComments.make({ artifactId: $.props.artifactId }))
			}
			return commands.length === 0 ? $.model : $.run(...commands)
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('comments', [props.artifactId], ([artifactId]) =>
			artifactCommentsStream(artifactId).pipe(
				Stream.map((comments) => CommentsBulkActionsMessage.ChangedComments({ comments })),
			),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => CommentsBulkActionsMessage.ChangedOrgMembers({ members }))),
		),
		Subscription.make(
			'can-append',
			zustandStream(useSessionInputStore, (state) => state.appendToEditor !== null).pipe(
				Stream.map((canAppend) => CommentsBulkActionsMessage.ChangedCanAppend({ canAppend })),
			),
		),
	],
	view: (h, model) =>
		CommentsBulkActionsDropdownView(h, {
			parent: h.div.class('contents'),
			state: commentsBulkActionsStateOf(model.threads, model.canAppend),
			class: h.props.class,
			onPicked: (action) => CommentsBulkActionsMessage.PickedAction({ action }),
		}),
})
