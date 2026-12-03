import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { mutate, readApi } from '@/effect-ui/query.ui'

import { InvitationPendingScreen } from './InvitationPendingScreen.ui'
import { RequestAccessAnonymous } from './RequestAccessAnonymous.ui'
import { RequestAccessLoggedIn } from './RequestAccessLoggedIn.ui'
import { RequestPendingScreenView } from './RequestPendingScreen.ui'

export type ArtifactInfoInaccessible = Extract<
	RiptideApiOutputs['public']['artifacts']['info'],
	{ exists: true; accessible: false }
>

const REQUEST_FAILED = 'Unable to request access. Please try again.'

const User = Schema.Struct({ id: Schema.String, email: Schema.NullOr(Schema.String) })
type User = typeof User.Type

const SubmittedVariant = Schema.Literals(['logged-in', 'anonymous', 'invited'])

const RequestAccessScreenProps = Schema.Struct({
	artifactId: Schema.String,
	lookup: opaque<ArtifactInfoInaccessible>(),
})

const RequestAccessScreenMessage = UiSchema.TaggedEnum({
	ChangedAuth: { isLoading: Schema.Boolean, user: Schema.NullOr(User) },
	RequestedAccess: { email: Schema.NullOr(Schema.String) },
	SucceededRequest: { alreadyInvited: Schema.Boolean, email: Schema.NullOr(Schema.String) },
	FailedAlreadyRequested: { retryAfter: Schema.String, email: Schema.NullOr(Schema.String) },
	FailedRequest: { errorMessage: Schema.String },
	StartedOver: {},
})
const Msg = RequestAccessScreenMessage

// `createMutation.mutate({ artifactId, email })`; its handlers read the signed-in user, so the update runs them.
const RequestAccess = Command.make(
	'cloud/request-access/RequestAccess',
	{ args: { artifactId: Schema.String, email: Schema.NullOr(Schema.String) } },
	({ artifactId, email }) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.public.accessRequests.create.mutationOptions({}), {
				artifactId,
				email: email ?? undefined,
			}),
		).pipe(
			Effect.match({
				onSuccess: (result) => Msg.SucceededRequest({ alreadyInvited: !!result.alreadyInvited, email }),
				onFailure: (error) => {
					if (isDefinedError(error) && error.code === 'ALREADY_REQUESTED_ACCESS') {
						return Msg.FailedAlreadyRequested({ retryAfter: error.data.retryAfter, email })
					}
					if (isDefinedError(error) && error.code === 'FEATURE_DISABLED') {
						return Msg.FailedRequest({ errorMessage: error.data.message })
					}
					return Msg.FailedRequest({ errorMessage: error.message || REQUEST_FAILED })
				},
			}),
		),
)

const userOf = (auth: ReturnType<typeof useAuth>): User | null =>
	auth.user ? { id: auth.user.id, email: auth.user.email ?? null } : null

interface AuthRead {
	readonly isLoading: boolean
	readonly user: User | null
}

const authOf = (auth: ReturnType<typeof useAuth>): AuthRead => ({ isLoading: auth.isLoading, user: userOf(auth) })

const sameAuth = (left: AuthRead, right: AuthRead) =>
	left.isLoading === right.isLoading &&
	(left.user === right.user ||
		(left.user !== null &&
			right.user !== null &&
			left.user.id === right.user.id &&
			left.user.email === right.user.email))

// The access screen of a shared artifact the visitor cannot open: `RequestAccessScreen(h, { props: { artifactId, lookup } })`.
export const RequestAccessScreen = Html.component({
	name: 'RequestAccessScreen',
	props: RequestAccessScreenProps,
	model: Schema.Struct({
		isLoading: Schema.Boolean,
		user: Schema.NullOr(User),
		// `submitted` of the React state, split in its fields.
		submittedVariant: Schema.NullOr(SubmittedVariant),
		submittedEmail: Schema.NullOr(Schema.String),
		submittedRetryAfter: Schema.NullOr(Schema.String),
		errorMessage: Schema.NullOr(Schema.String),
		// `createMutation.isPending`.
		isSubmitting: Schema.Boolean,
	}),
	message: RequestAccessScreenMessage,
	restore: false,
}).make({
	init: () => {
		const auth = authOf(readBridge(AuthBridge))
		return {
			isLoading: auth.isLoading,
			user: auth.user,
			submittedVariant: null,
			submittedEmail: null,
			submittedRetryAfter: null,
			errorMessage: null,
			isSubmitting: false,
		}
	},
	update: {
		ChangedAuth: ($, { isLoading, user }) => $.evolve({ isLoading, user }),
		RequestedAccess: ($, { email }) =>
			$.evolve({ errorMessage: null, isSubmitting: true }).run(
				RequestAccess.make({ artifactId: $.props.artifactId, email }),
			),
		SucceededRequest: ($, { alreadyInvited, email }) => {
			const { user } = $.model
			if (alreadyInvited) {
				return $.evolve({ isSubmitting: false, submittedVariant: 'invited' })
			}
			if (user?.id) {
				return $.evolve({
					isSubmitting: false,
					submittedVariant: 'logged-in',
					submittedEmail: user.email ?? email ?? null,
					submittedRetryAfter: null,
				})
			}
			if (email) {
				return $.evolve({
					isSubmitting: false,
					submittedVariant: 'anonymous',
					submittedEmail: email,
					submittedRetryAfter: null,
				})
			}
			return $.evolve({ isSubmitting: false })
		},
		FailedAlreadyRequested: ($, { retryAfter, email }) => {
			const { user } = $.model
			return user?.id
				? $.evolve({
						isSubmitting: false,
						submittedVariant: 'logged-in',
						submittedEmail: user.email ?? email ?? null,
						submittedRetryAfter: retryAfter,
					})
				: $.evolve({
						isSubmitting: false,
						submittedVariant: 'anonymous',
						submittedEmail: email ?? '',
						submittedRetryAfter: null,
					})
		},
		FailedRequest: ($, { errorMessage }) => $.evolve({ isSubmitting: false, errorMessage }),
		StartedOver: ($) =>
			$.evolve({
				errorMessage: null,
				submittedVariant: null,
				submittedEmail: null,
				submittedRetryAfter: null,
			}),
	},
	subscriptions: () => [
		Subscription.make(
			'request-access-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(authOf),
				Stream.changesWith(sameAuth),
				Stream.map(({ isLoading, user }) => Msg.ChangedAuth({ isLoading, user })),
			),
		),
	],
	view: (h, model) => {
		const { artifactId, lookup } = h.props
		const { user } = model

		if (model.isLoading) {
			return h.div
				.class('flex min-h-full items-center justify-center p-6')
				.children(SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8 text-muted-foreground' }))
		}

		if (model.submittedVariant === 'invited') {
			return InvitationPendingScreen(h, { lookup })
		}

		if (model.submittedVariant === 'anonymous') {
			return RequestPendingScreenView(h, {
				lookup,
				variant: 'anonymous',
				email: model.submittedEmail ?? undefined,
				onStartOver: () => Msg.StartedOver(),
			})
		}

		if (model.submittedVariant === 'logged-in') {
			return RequestPendingScreenView(h, {
				lookup,
				variant: 'logged-in',
				email: model.submittedEmail ?? undefined,
				retryAfter: model.submittedRetryAfter,
			})
		}

		if (user?.id && user.email) {
			const { email } = user
			return RequestAccessLoggedIn(h, {
				lookup,
				email,
				isSubmitting: model.isSubmitting,
				errorMessage: model.errorMessage,
				onRequestAccess: () => Msg.RequestedAccess({ email }),
			})
		}

		return RequestAccessAnonymous(h, {
			key: 'request-access-anonymous',
			props: { artifactId, lookup, isSubmitting: model.isSubmitting, errorMessage: model.errorMessage },
			onEmit: { RequestedAccess: ({ email }) => Msg.RequestedAccess({ email }) },
		})
	},
})
