import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { CommentThreadGroup } from '@humanlayer/ui/components/artifact-comment-panel.ui'
import type { UserInfo } from '@humanlayer/ui/components/comment-thread.ui'
import { CommentThread } from '@humanlayer/ui/components/comment-thread.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { GetMarkdownContextForComment } from '@humanlayer/ui/lib/comment-utils'
import { Effect, Schema, Stream } from 'effect'

import { useSessionInputStore } from '@/hooks/stores/sessionInputStore'
import {
	deleteComment,
	editComment,
	replyComment,
	resolveComment,
	unresolveComment,
} from '@/hooks/useCommentActions.ui'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'

export const WiredCommentThreadProps = Schema.Struct({
	thread: opaque<CommentThreadGroup>(),
	artifactFilename: Schema.optional(Schema.String),
	/** Live call sites always supply the editor-derived context resolver. */
	getMarkdownContextForComment: opaque<GetMarkdownContextForComment>(),
	// React's `onCollapse !== undefined`.
	canCollapse: Schema.optional(Schema.Boolean),
	isOutdated: Schema.optional(Schema.Boolean),
})

export const WiredCommentThreadEvents = UiSchema.TaggedEnum({
	// `onCollapse`.
	Collapsed: {},
})

const WiredCommentThreadMessage = UiSchema.TaggedEnum({
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	ChangedCanAppendToAgentInput: { canAppendToAgentInput: Schema.Boolean },
	DeletedComment: { commentId: Schema.String },
	EditedComment: { commentId: Schema.String, contentText: Schema.String, contentJson: Schema.String },
	ResolvedComment: { commentId: Schema.String },
	UnresolvedComment: { commentId: Schema.String },
	CollapsedThread: {},
	RequestedAppendToAgentInput: { text: Schema.String },
})

const DeleteComment = Command.make(
	'app/wired-comment-thread/DeleteComment',
	{ args: { commentId: Schema.String } },
	({ commentId }) => deleteComment(commentId).pipe(Effect.as(Component.noop)),
)

const EditComment = Command.make(
	'app/wired-comment-thread/EditComment',
	{ args: { commentId: Schema.String, contentText: Schema.String, contentJson: Schema.String } },
	({ commentId, contentText, contentJson }) =>
		editComment(commentId, contentText, contentJson).pipe(Effect.as(Component.noop)),
)

const ResolveComment = Command.make(
	'app/wired-comment-thread/ResolveComment',
	{ args: { commentId: Schema.String } },
	({ commentId }) => resolveComment(commentId).pipe(Effect.as(Component.noop)),
)

const UnresolveComment = Command.make(
	'app/wired-comment-thread/UnresolveComment',
	{ args: { commentId: Schema.String } },
	({ commentId }) => unresolveComment(commentId).pipe(Effect.as(Component.noop)),
)

// `appendToEditor` as the session input store holds it now: the editor registers its handler there.
const AppendToAgentInput = Command.make(
	'app/wired-comment-thread/AppendToAgentInput',
	{ args: { text: Schema.String } },
	({ text }) =>
		Effect.sync(() => {
			useSessionInputStore.getState().appendToEditor?.(text)
		}).pipe(Effect.as(Component.noop)),
)

const noUser: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const noMembers: OrgMembersState = { membersMap: new Map(), isLoading: true }

const userLookupOf = (membersMap: ReadonlyMap<string, OrgMember>) => {
	const lookup = new Map<string, UserInfo>()
	for (const [id, member] of membersMap) {
		lookup.set(id, {
			displayName: [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email,
			avatarUrl: member.profilePictureUrl,
		})
	}
	return lookup
}

// App-connected comment leaf. The caller supplies only the thread and presentation details that belong to its surface;
// identity, member data, mutations and the session-input bridge are derived here.
// Draw it as `WiredCommentThread(h, { key, props: { thread, artifactFilename, getMarkdownContextForComment, canCollapse, isOutdated }, onEmit: { Collapsed: () => ... } })`.
export const WiredCommentThread = Html.component({
	name: 'WiredCommentThread',
	props: WiredCommentThreadProps,
	model: Schema.Struct({
		user: opaque<UserInfoState>(),
		members: opaque<OrgMembersState>(),
		// What `useMemo` derived from the members: kept so the child keeps its props while nothing changed.
		userLookup: opaque<Map<string, UserInfo>>(),
		// Whether the session input editor registered its append handler: the Command reads the handler itself.
		canAppendToAgentInput: Schema.Boolean,
	}),
	message: WiredCommentThreadMessage,
	events: WiredCommentThreadEvents,
}).make({
	init: () => ({
		user: noUser,
		members: noMembers,
		userLookup: new Map<string, UserInfo>(),
		canAppendToAgentInput: useSessionInputStore.getState().appendToEditor !== null,
	}),
	update: {
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ members, userLookup: userLookupOf(members.membersMap) }),
		ChangedCanAppendToAgentInput: ($, { canAppendToAgentInput }) => $.evolve({ canAppendToAgentInput }),
		DeletedComment: ($, { commentId }) => $.run(DeleteComment.make({ commentId })),
		EditedComment: ($, { commentId, contentText, contentJson }) =>
			$.run(EditComment.make({ commentId, contentText, contentJson })),
		ResolvedComment: ($, { commentId }) => $.run(ResolveComment.make({ commentId })),
		UnresolvedComment: ($, { commentId }) => $.run(UnresolveComment.make({ commentId })),
		CollapsedThread: ($) => ($.props.canCollapse === true ? $.emit(WiredCommentThreadEvents.Collapsed()) : $.model),
		RequestedAppendToAgentInput: ($, { text }) => $.run(AppendToAgentInput.make({ text })),
	},
	subscriptions: () => [
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((user) => WiredCommentThreadMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => WiredCommentThreadMessage.ChangedOrgMembers({ members }))),
		),
		Subscription.make(
			'can-append-to-agent-input',
			zustandStream(useSessionInputStore, (state) => state.appendToEditor !== null).pipe(
				Stream.map((canAppendToAgentInput) =>
					WiredCommentThreadMessage.ChangedCanAppendToAgentInput({ canAppendToAgentInput }),
				),
			),
		),
	],
	view: (h, model) => {
		const { thread, artifactFilename, getMarkdownContextForComment, isOutdated } = h.props
		const { root, replies } = thread
		const user = model.user
		const scope = {
			artifactId: root.artifact_id,
			taskId: root.task_id,
			resourceOwnerUserId: root.resource_owner_user_id,
		}
		return CommentThread(h, {
			props: {
				artifactFilename,
				rootComment: root,
				replies,
				// `replyComment` reports whether the user's organization is known yet; it only reads, so it runs at once.
				onReply: (parentCommentId, contentText, contentJson) =>
					Effect.runSync(replyComment(user, scope, parentCommentId, contentText, contentJson)),
				canEdit: true,
				canResolve: !root.is_resolved,
				canUnresolve: root.is_resolved,
				canCollapse: h.props.canCollapse,
				canAppendToAgentInput: model.canAppendToAgentInput,
				currentUserId: user.userId ?? '',
				userLookup: model.userLookup,
				getMarkdownContextForComment,
				isOutdated,
			},
			onEmit: {
				Deleted: ({ commentId }) => WiredCommentThreadMessage.DeletedComment({ commentId }),
				Edited: ({ commentId, contentText, contentJson }) =>
					WiredCommentThreadMessage.EditedComment({ commentId, contentText, contentJson }),
				Resolved: ({ commentId }) => WiredCommentThreadMessage.ResolvedComment({ commentId }),
				Unresolved: ({ commentId }) => WiredCommentThreadMessage.UnresolvedComment({ commentId }),
				Collapsed: () => WiredCommentThreadMessage.CollapsedThread(),
				RequestedAppendToAgentInput: ({ text }) =>
					WiredCommentThreadMessage.RequestedAppendToAgentInput({ text }),
			},
		})
	},
})
