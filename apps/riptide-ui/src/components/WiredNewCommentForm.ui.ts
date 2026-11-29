import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	NewCommentForm,
	PendingCommentAnchorSchema,
	clearNewCommentDraft,
} from '@humanlayer/ui/components/new-comment-form.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { createComment } from '@/hooks/useCommentActions.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'

export const WiredNewCommentFormProps = Schema.Struct({
	artifactId: Schema.String,
	taskId: Schema.String,
	resourceOwnerUserId: Schema.String,
	anchor: Schema.optional(PendingCommentAnchorSchema),
	// React's `onClose !== undefined`: shows the form's discard button.
	canClose: Schema.optional(Schema.Boolean),
})

export const WiredNewCommentFormEvents = UiSchema.TaggedEnum({
	// Closes the surface and clears any editor-owned pending highlight (`onClose`).
	RequestedClose: {},
})

const WiredNewCommentFormMessage = UiSchema.TaggedEnum({
	ChangedUserInfo: { user: opaque<UserInfoState>() },
	ChangedOrgMembers: { members: opaque<OrgMembersState>() },
	SubmittedForm: {
		contentText: Schema.String,
		contentJson: Schema.String,
		anchor: Schema.optional(PendingCommentAnchorSchema),
	},
	CancelledForm: {},
	CompletedSubmitComment: { created: Schema.Boolean },
})

// `handleSubmit`: create the comment; when it was created, toast and clear the form's draft. `false` keeps the draft.
const SubmitComment = Command.make(
	'app/wired-new-comment-form/SubmitComment',
	{
		args: {
			user: opaque<UserInfoState>(),
			artifactId: Schema.String,
			taskId: Schema.String,
			resourceOwnerUserId: Schema.String,
			contentText: Schema.String,
			contentJson: Schema.String,
			anchor: Schema.optional(PendingCommentAnchorSchema),
		},
	},
	({ user, artifactId, taskId, resourceOwnerUserId, contentText, contentJson, anchor }) =>
		createComment(user, { artifactId, taskId, resourceOwnerUserId, contentText, contentJson, anchor }).pipe(
			Effect.tap((created) =>
				Effect.sync(() => {
					if (created) {
						toast.success('Comment added', { duration: 3000, closeButton: true })
						clearNewCommentDraft(artifactId)
					}
				}),
			),
			Effect.map((created) => WiredNewCommentFormMessage.CompletedSubmitComment({ created })),
		),
)

const noUser: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const noMembers: OrgMembersState = { membersMap: new Map(), isLoading: true }

// App-connected new-comment leaf. Draft persistence stays in the pure form, while mutation success and surface cleanup are
// coordinated here. Draw it as `WiredNewCommentForm(h, { props: { artifactId, taskId, resourceOwnerUserId, anchor, canClose }, onEmit: { RequestedClose: () => ... } })`.
export const WiredNewCommentForm = Html.component({
	name: 'WiredNewCommentForm',
	props: WiredNewCommentFormProps,
	model: Schema.Struct({ user: opaque<UserInfoState>(), members: opaque<OrgMembersState>() }),
	message: WiredNewCommentFormMessage,
	events: WiredNewCommentFormEvents,
}).make({
	init: () => ({ user: noUser, members: noMembers }),
	update: {
		ChangedUserInfo: ($, { user }) => $.evolve({ user }),
		ChangedOrgMembers: ($, { members }) => $.evolve({ members }),
		SubmittedForm: ($, { contentText, contentJson, anchor }) =>
			$.run(
				SubmitComment.make({
					user: $.model.user,
					artifactId: $.props.artifactId,
					taskId: $.props.taskId,
					resourceOwnerUserId: $.props.resourceOwnerUserId,
					contentText,
					contentJson,
					anchor: anchor ?? $.props.anchor,
				}),
			),
		CancelledForm: ($) => $.emit(WiredNewCommentFormEvents.RequestedClose()),
		CompletedSubmitComment: ($, { created }) =>
			created ? $.emit(WiredNewCommentFormEvents.RequestedClose()) : $.model,
	},
	subscriptions: () => [
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((user) => WiredNewCommentFormMessage.ChangedUserInfo({ user }))),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => WiredNewCommentFormMessage.ChangedOrgMembers({ members }))),
		),
	],
	view: (h, model) => {
		const { artifactId, anchor, canClose } = h.props
		const { userId } = model.user
		const currentMember = userId ? model.members.membersMap.get(userId) : undefined
		const currentUserDisplayName = currentMember
			? [currentMember.firstName, currentMember.lastName].filter(Boolean).join(' ') || currentMember.email
			: undefined
		return NewCommentForm(h, {
			props: {
				artifactId,
				pendingCommentAnchor: anchor,
				canCancelHighlight: canClose,
				currentUserDisplayName,
			},
			onEmit: {
				Submitted: ({ contentText, contentJson, anchor: submittedAnchor }) =>
					WiredNewCommentFormMessage.SubmittedForm({ contentText, contentJson, anchor: submittedAnchor }),
				CancelledHighlight: () => WiredNewCommentFormMessage.CancelledForm(),
			},
		})
	},
})
