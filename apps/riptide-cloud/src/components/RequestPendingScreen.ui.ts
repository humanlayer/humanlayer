import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Schema, Stream } from 'effect'
import { Clock } from 'lucide'

import {
	accessRequestCardClass,
	accessRequestDescriptionClass,
	accessRequestFooterClass,
	accessRequestGhostButtonClass,
	accessRequestHeadingClass,
	accessRequestMonoStyle,
	accessRequestShellClass,
} from '@/components/RequestAccessLoggedIn.ui'
import type { ArtifactInfoInaccessible } from '@/components/RequestAccessScreen.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { mutate, readApi } from '@/effect-ui/query.ui'

import { InvitationPendingScreen } from './InvitationPendingScreen.ui'

const REQUEST_AGAIN_FAILED = 'Unable to request again. Please try later.'

const formatRelativeDistance = (from: Date, to: Date) => {
	const diffMs = Math.max(0, to.getTime() - from.getTime())
	const minutes = Math.round(diffMs / 60_000)
	if (minutes < 1) {
		return 'just now'
	}
	if (minutes < 60) {
		return `${minutes} minute${minutes === 1 ? '' : 's'}`
	}

	const hours = Math.round(minutes / 60)
	if (hours < 24) {
		return `${hours} hour${hours === 1 ? '' : 's'}`
	}

	const days = Math.round(hours / 24)
	return `${days} day${days === 1 ? '' : 's'}`
}

const formatRequestedAt = (value: string | null) => {
	if (!value) {
		return 'Just now'
	}
	const requestedAt = new Date(value)
	if (Number.isNaN(requestedAt.getTime())) {
		return 'Recently'
	}
	const distance = formatRelativeDistance(requestedAt, new Date())
	return distance === 'just now' ? distance : `${distance} ago`
}

const formatRetryHint = (value: string) => {
	const retryAt = new Date(value)
	if (Number.isNaN(retryAt.getTime())) {
		return 'You can re-request once per day.'
	}

	const now = new Date()
	if (retryAt <= now) {
		return 'This will send another notification to all admins'
	}

	return `You can re-request once per day - try again in ${formatRelativeDistance(now, retryAt)}`
}

const RequestInfoRow = <Msg>(h: Html.H<Msg>, input: { readonly label: string; readonly value: string }) =>
	h.div
		.class('mb-1 flex justify-between gap-3 last:mb-0')
		.children(
			h.span.class('text-[#a6adc8]').children(input.label),
			h.span.class('truncate text-right').children(input.value),
		)

const RequestInfo = <Msg>(
	h: Html.H<Msg>,
	input: { readonly lookup: ArtifactInfoInaccessible; readonly email?: string | undefined },
) =>
	h.div
		.class('mb-4 border border-[#45475a] bg-[#313244] p-3 text-left text-[11px] leading-tight text-[#cdd6f4]')
		.children(
			RequestInfoRow(h, { label: 'Organization:', value: input.lookup.organizationName }),
			input.email ? RequestInfoRow(h, { label: 'Your email:', value: input.email }) : null,
			RequestInfoRow(h, { label: 'Requested:', value: formatRequestedAt(input.lookup.lastRequestedAt) }),
		)

// The pending screen as a pure view: `RequestPendingScreenView(h, { lookup, variant, email?, retryAfter?, isSubmitting?,
// errorMessage?, onRequestAgain?: () => msg, onStartOver?: () => msg })`.
export const RequestPendingScreenView = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly lookup: ArtifactInfoInaccessible
		readonly variant: 'logged-in' | 'anonymous'
		readonly email?: string | undefined
		readonly retryAfter?: string | null | undefined
		readonly isSubmitting?: boolean | undefined
		readonly errorMessage?: string | null | undefined
		readonly onRequestAgain?: (() => NoInfer<Msg> | undefined) | undefined
		readonly onStartOver?: (() => NoInfer<Msg> | undefined) | undefined
	},
) => {
	const { lookup, variant, email, onRequestAgain, onStartOver } = input
	const isSubmitting = input.isSubmitting ?? false
	const retryHint = input.retryAfter ? formatRetryHint(input.retryAfter) : null

	const anonymousDescription = [
		`Your request is in the queue. An admin at ${lookup.organizationName} will email you an invite if approved`,
		' - check your inbox for ',
		email ? h.strong.class('font-semibold text-[#cdd6f4]').children(email) : '',
		'.',
	]
	const description =
		variant === 'anonymous'
			? email
				? anonymousDescription
				: [anonymousDescription[0], '.']
			: [
					"You've already requested access to this organization. We'll notify you by email when your request is approved.",
				]

	const requestAgainButton = (disabled: boolean, handler: (() => NoInfer<Msg> | undefined) | undefined) => {
		const button = Button(h, {
			class: 'mb-2 h-auto min-h-0 w-full rounded-none border border-[#45475a] !bg-transparent px-4 py-2 text-[12px] uppercase tracking-[0.05em] !text-[#cba6f7] hover:border-[#cba6f7] hover:!bg-transparent disabled:cursor-not-allowed disabled:opacity-50',
		}).disabled(disabled)
		return handler === undefined ? button : button.on('click', () => handler())
	}

	const startOver = onStartOver
		? h.button
				.attr('type', 'button')
				.class('cursor-pointer border-0 bg-transparent p-0 text-[#cba6f7] no-underline hover:underline')
				.on('click', () => onStartOver())
				.children('Start over')
		: h.a.attr('href', '.').class('text-[#cba6f7] no-underline hover:underline').children('Start over')

	return h.div
		.class(accessRequestShellClass)
		.style(accessRequestMonoStyle)
		.children(
			Card(h, { class: `${accessRequestCardClass} !max-w-[440px]` }).children(
				Icon(h, 'Clock', Clock, { class: 'mx-auto mb-3 h-12 w-12 text-[#f9e2af]' }),
				h.h2.class(accessRequestHeadingClass).children('Request Pending'),
				Badge(h, {
					variant: 'outline',
					class: 'mx-auto mb-4 w-fit border-[#f9e2af] bg-[rgba(249,226,175,0.2)] px-2 py-0.5 text-[10px] uppercase tracking-[0.05em] text-[#f9e2af]',
				}).children('Awaiting Approval'),
				h.p.class(accessRequestDescriptionClass).children(description),

				RequestInfo(h, { lookup, email: variant === 'anonymous' ? email : undefined }),

				variant === 'logged-in'
					? [
							requestAgainButton(isSubmitting, onRequestAgain)
								.key('request-again')
								.children(isSubmitting ? 'Requesting...' : 'Request Again'),
							h.p
								.key('request-hint')
								.class('mb-4 text-[10px] text-[#a6adc8]')
								.children(retryHint ?? 'This will send another notification to all admins'),
						]
					: [
							requestAgainButton(true, undefined).key('request-again').children('Request Again'),
							h.p
								.key('request-hint')
								.class('mb-4 text-[10px] text-[#a6adc8]')
								.children('You can re-request once per day.'),
						],

				variant === 'logged-in'
					? Button(h, {
							variant: 'ghost',
							class: accessRequestGhostButtonClass,
							element: h.a.attr('href', '/'),
						}).children('Back to Home')
					: null,

				variant === 'logged-in' && email
					? h.div.class(accessRequestFooterClass).children('Logged in as ', email)
					: null,
				variant === 'anonymous'
					? h.div
							.class(accessRequestFooterClass)
							.children(
								'Wrong email?',
								' ',
								startOver,
								' ',
								' ·  Have an account?',
								' ',
								h.a
									.attr('href', '/auth/signin')
									.class('text-[#cba6f7] no-underline hover:underline')
									.children('Sign in'),
							)
					: null,
				input.errorMessage ? h.p.class('mt-3 text-[12px] text-destructive').children(input.errorMessage) : null,
			),
		)
}

const User = Schema.Struct({ id: Schema.String, email: Schema.NullOr(Schema.String) })

export const RequestPendingScreenProps = Schema.Struct({
	artifactId: Schema.String,
	lookup: opaque<ArtifactInfoInaccessible>(),
})

const RequestPendingScreenMessage = UiSchema.TaggedEnum({
	ChangedUser: { user: Schema.NullOr(User) },
	ClickedRequestAgain: {},
	SucceededRequestAgain: { alreadyInvited: Schema.Boolean },
	FailedAlreadyRequested: { retryAfter: Schema.String },
	FailedRequestAgain: { errorMessage: Schema.String },
})

// `requestAgainMutation.mutate({ artifactId, email })`, with the handlers of its options.
const RequestAgain = Command.make(
	'cloud/request-pending/RequestAgain',
	{ args: { artifactId: Schema.String, email: Schema.optional(Schema.String) } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.public.accessRequests.create.mutationOptions({}), {
				artifactId: input.artifactId,
				email: input.email,
			}),
		).pipe(
			Effect.match({
				onSuccess: (result) =>
					RequestPendingScreenMessage.SucceededRequestAgain({ alreadyInvited: !!result.alreadyInvited }),
				onFailure: (error) =>
					isDefinedError(error) && error.code === 'ALREADY_REQUESTED_ACCESS'
						? RequestPendingScreenMessage.FailedAlreadyRequested({ retryAfter: error.data.retryAfter })
						: RequestPendingScreenMessage.FailedRequestAgain({
								errorMessage: error.message || REQUEST_AGAIN_FAILED,
							}),
			}),
		),
)

type User = typeof User.Type

const userOf = (auth: ReturnType<typeof useAuth>): User | null =>
	auth.user ? { id: auth.user.id, email: auth.user.email ?? null } : null

const sameUser = (left: User | null, right: User | null) =>
	left === right || (left !== null && right !== null && left.id === right.id && left.email === right.email)

// The screen after a request went in: `RequestPendingScreen(h, { props: { artifactId, lookup } })`. "Request Again" asks
// again; an invitation that went out in the meantime shows the check-your-email screen.
export const RequestPendingScreen = Html.component({
	name: 'RequestPendingScreen',
	props: RequestPendingScreenProps,
	model: Schema.Struct({
		user: Schema.NullOr(User),
		retryAfter: Schema.NullOr(Schema.String),
		errorMessage: Schema.NullOr(Schema.String),
		invited: Schema.Boolean,
		// `requestAgainMutation.isPending`.
		isSubmitting: Schema.Boolean,
	}),
	message: RequestPendingScreenMessage,
}).make({
	init: () => ({
		user: userOf(readBridge(AuthBridge)),
		retryAfter: null,
		errorMessage: null,
		invited: false,
		isSubmitting: false,
	}),
	update: {
		ChangedUser: ($, { user }) => $.evolve({ user }),
		ClickedRequestAgain: ($) =>
			$.model.user === null || $.model.isSubmitting
				? $.model
				: $.evolve({ errorMessage: null, isSubmitting: true }).run(
						RequestAgain.make({ artifactId: $.props.artifactId, email: $.model.user.email ?? undefined }),
					),
		SucceededRequestAgain: ($, { alreadyInvited }) =>
			$.evolve({ retryAfter: null, isSubmitting: false, invited: $.model.invited || alreadyInvited }),
		FailedAlreadyRequested: ($, { retryAfter }) => $.evolve({ retryAfter, isSubmitting: false }),
		FailedRequestAgain: ($, { errorMessage }) => $.evolve({ errorMessage, isSubmitting: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'request-pending-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(userOf),
				Stream.changesWith(sameUser),
				Stream.map((user) => RequestPendingScreenMessage.ChangedUser({ user })),
			),
		),
	],
	view: (h, model) => {
		const { lookup } = h.props
		if (model.invited) {
			return InvitationPendingScreen(h, { lookup })
		}
		const { user } = model
		return RequestPendingScreenView(h, {
			lookup,
			variant: user?.id ? 'logged-in' : 'anonymous',
			email: user?.email ?? undefined,
			retryAfter: model.retryAfter,
			isSubmitting: model.isSubmitting,
			errorMessage: model.errorMessage,
			onRequestAgain: user?.id ? () => RequestPendingScreenMessage.ClickedRequestAgain() : undefined,
		})
	},
})
