import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProviderLoginStatus } from '@humanlayer/db/tables/provider-login-requests'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema } from 'effect'
import { Copy, ExternalLink, RefreshCw } from 'lucide'
import { toast } from 'sonner'

import { hasProviderSignIn } from '@/services/coding-agent-auth'

import { hostBlockedMessage, providerSignInStatusLabel } from './provider-sign-in-labels'

const ProviderSignInProviderSchema = Schema.Literals(['claude', 'codex'])
const SignInButtonSize = Schema.Literals(['sm', 'xs'])

export const ProviderSignInHostSchema = Schema.Union([
	Schema.Struct({ state: Schema.Literal('ready') }),
	Schema.Struct({ state: Schema.Literal('offline') }),
	Schema.Struct({ state: Schema.Literal('outdated'), daemonVersion: Schema.String }),
])

export const ProviderSignInRequestSchema = Schema.Struct({
	id: Schema.String,
	status: opaque<ProviderLoginStatus>(),
	url: Schema.NullOr(Schema.String),
	userCode: Schema.NullOr(Schema.String),
	submittedCode: Schema.NullOr(Schema.String),
	error: Schema.NullOr(Schema.String),
	accountLabel: Schema.NullOr(Schema.String),
})

type RequestType = typeof ProviderSignInRequestSchema.Type
type SizeType = typeof SignInButtonSize.Type

export type ProviderSignInProvider = 'claude' | 'codex'

/** Whether the selected host can run a sign-in: it must be online and its daemon new enough to pick one up. */
export type ProviderSignInHost =
	| { readonly state: 'ready' }
	| { readonly state: 'offline' }
	| { readonly state: 'outdated'; readonly daemonVersion: string }

export interface ProviderSignInRequest {
	readonly id: string
	readonly status: ProviderLoginStatus
	readonly url: string | null
	readonly userCode: string | null
	readonly submittedCode: string | null
	readonly error: string | null
	readonly accountLabel: string | null
}

export const PROVIDER_SIGN_IN_LABELS: Record<ProviderSignInProvider, { name: string; signIn: string }> = {
	claude: { name: 'Claude Code', signIn: 'Sign in to Claude' },
	codex: { name: 'Codex', signIn: 'Sign in to ChatGPT' },
}

export const STATUS_TONES: Record<ProviderLoginStatus | 'idle', { badge: string; panel: string }> = {
	idle: { badge: 'text-muted-foreground', panel: 'border-border' },
	requested: { badge: 'text-accent', panel: 'border-accent' },
	awaiting_approval: { badge: 'text-accent', panel: 'border-accent' },
	succeeded: {
		badge: 'text-[var(--terminal-success)]',
		panel: 'border-[var(--terminal-success)]/40 bg-[var(--terminal-success)]/5',
	},
	failed: { badge: 'text-muted-foreground', panel: 'border-border' },
	cancelled: { badge: 'text-muted-foreground', panel: 'border-border' },
}

export const ICON_SIZE: Record<SizeType, string> = { sm: 'size-3.5', xs: 'size-3' }

// The events every piece reports: the caller owns the sign-in itself and the app's window.
export const ProviderSignInCardEvents = UiSchema.TaggedEnum({
	RequestedSignIn: {},
	RequestedCancel: { requestId: Schema.String },
	RequestedSubmitCode: { requestId: Schema.String, code: Schema.String },
	RequestedOpenUrl: { url: Schema.String },
	RequestedOpenDaemonSettings: {},
})

// `navigator.clipboard.writeText(value).then(() => toast.success(...))`: a rejected write toasts nothing.
const CopyToClipboard = Command.make(
	'app/provider-sign-in/CopyToClipboard',
	{ args: { value: Schema.String, label: Schema.String } },
	({ value, label }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(value)).pipe(
			Effect.andThen(
				Effect.sync(() => {
					toast.success(`${label} copied`)
				}),
			),
			Effect.catchCause(() => Effect.void),
			Effect.as(Component.noop),
		),
)

const CopyButtonMessage = UiSchema.TaggedEnum({ ClickedCopy: {} })

const CopyButton = Html.component({
	name: 'ProviderSignInCopyButton',
	props: Schema.Struct({ value: Schema.String, label: Schema.String, size: SignInButtonSize }),
	model: Schema.Null,
	message: CopyButtonMessage,
}).make({
	init: () => null,
	update: {
		ClickedCopy: ($) => $.run(CopyToClipboard.make({ value: $.props.value, label: $.props.label })),
	},
	view: (h) =>
		Button(h, { type: 'button', variant: 'ghost', size: h.props.size })
			.on('click', CopyButtonMessage.ClickedCopy())
			.children(Icon(h, 'Copy', Copy, { class: ICON_SIZE[h.props.size] }), ' Copy'),
})

const PasteCodeFormEvents = UiSchema.TaggedEnum({
	RequestedSubmitCode: { requestId: Schema.String, code: Schema.String },
})

const PasteCodeFormMessage = UiSchema.TaggedEnum({
	UpdatedCode: { value: Schema.String },
	SubmittedForm: {},
})

// The caller keys it on `submittedCode`, so a submitted code starts the form over as React's `key` did.
const PasteCodeForm = Html.component({
	name: 'ProviderSignInPasteCodeForm',
	props: Schema.Struct({
		requestId: Schema.String,
		submittedCode: Schema.NullOr(Schema.String),
		size: SignInButtonSize,
	}),
	model: Schema.Struct({ code: Schema.String }),
	message: PasteCodeFormMessage,
	events: PasteCodeFormEvents,
}).make({
	init: () => ({ code: '' }),
	update: {
		UpdatedCode: ($, { value }) => $.evolve({ code: value }),
		SubmittedForm: ($) =>
			$.model.code.trim()
				? $.emit(
						PasteCodeFormEvents.RequestedSubmitCode({
							requestId: $.props.requestId,
							code: $.model.code.trim(),
						}),
					)
				: $.model,
	},
	view: (h, model) => {
		const isChecking = h.props.submittedCode !== null
		return h.form
			.class('flex gap-2')
			.on('submit', PasteCodeFormMessage.SubmittedForm(), { preventDefault: true })
			.children(
				h.input
					.attrs({
						'aria-label': 'Code from the browser',
						placeholder: 'Paste the code from the browser',
					})
					.class(
						'min-w-0 flex-1 border-b bg-transparent px-1 py-2 font-mono text-xs outline-none focus:border-primary',
					)
					.value(model.code)
					.disabled(isChecking)
					.on('input', ({ value }) => PasteCodeFormMessage.UpdatedCode({ value })),
				Button(h, { type: 'submit', variant: 'secondary', size: h.props.size })
					.disabled(isChecking || !model.code.trim())
					.children(isChecking ? 'Checking…' : 'Continue'),
			)
	},
})

const awaitingApproval = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly request: RequestType
		readonly url: string
		readonly size: SizeType
		readonly onSubmitCode: (requestId: string, code: string) => Msg
		readonly onOpenUrl: (url: string) => Msg
	},
) => {
	const { request, url, size } = input
	const usesDeviceCode = request.userCode !== null
	return h.div.class('space-y-2 bg-accent/10 px-3 py-2.5').children(
		h.div.class('flex flex-wrap items-center gap-2').children(
			h.span
				.class('text-foreground')
				.children(usesDeviceCode ? 'Enter this code on the sign-in page' : 'Approve access in the browser'),
			Button(h, { type: 'button', variant: 'secondary', size })
				.on('click', input.onOpenUrl(url))
				.children(Icon(h, 'ExternalLink', ExternalLink, { class: ICON_SIZE[size] }), ' Open sign-in page'),
			CopyButton(h, { key: 'link', props: { value: url, label: 'Link', size } }),
		),
		request.userCode
			? h.div
					.class('flex items-center gap-2')
					.children(
						h.code
							.class('bg-muted/60 px-3 py-1.5 text-base tracking-[0.2em] text-foreground')
							.children(request.userCode),
						CopyButton(h, { key: 'code', props: { value: request.userCode, label: 'Code', size } }),
					)
			: PasteCodeForm(h, {
					key: request.submittedCode ?? '',
					props: { requestId: request.id, submittedCode: request.submittedCode, size },
					onEmit: {
						RequestedSubmitCode: ({ requestId, code }) => input.onSubmitCode(requestId, code),
					},
				}),
		h.p
			.class('text-xs')
			.children(
				usesDeviceCode
					? 'This finishes on its own once you approve.'
					: 'The sign-in page shows a code after you approve access. Paste it here.',
			),
	)
}

const MessagesMessage = UiSchema.TaggedEnum({
	ClickedOpenUrl: { url: Schema.String },
	RequestedSubmitCodeForm: { requestId: Schema.String, code: Schema.String },
})

export const ProviderSignInMessagesProps = Schema.Struct({
	request: Schema.NullOr(ProviderSignInRequestSchema),
	size: Schema.optional(SignInButtonSize),
})

export const ProviderSignInMessagesEvents = UiSchema.TaggedEnum({
	RequestedSubmitCode: { requestId: Schema.String, code: Schema.String },
	RequestedOpenUrl: { url: Schema.String },
})

// Draws nothing (an empty text node) unless there is an error, a request in flight or a page to approve on.
export const ProviderSignInMessages = Html.component({
	name: 'ProviderSignInMessages',
	props: ProviderSignInMessagesProps,
	model: Schema.Null,
	message: MessagesMessage,
	events: ProviderSignInMessagesEvents,
}).make({
	init: () => null,
	update: {
		ClickedOpenUrl: ($, { url }) => $.emit(ProviderSignInMessagesEvents.RequestedOpenUrl({ url })),
		RequestedSubmitCodeForm: ($, { requestId, code }) =>
			$.emit(ProviderSignInMessagesEvents.RequestedSubmitCode({ requestId, code })),
	},
	view: (h) => {
		const { request, size = 'sm' } = h.props
		const status = request?.status ?? 'idle'
		const approvalUrl = request && request.status === 'awaiting_approval' ? request.url : null
		if (!request?.error && status !== 'requested' && !approvalUrl) {
			return h.text('')
		}
		return h.div.class('space-y-2 text-sm text-muted-foreground').children(
			request?.error
				? h.p
						.class(status === 'failed' || status === 'cancelled' ? 'text-xs' : 'text-destructive')
						.children(request.error)
				: undefined,
			status === 'requested' ? h.p.children('Asking the daemon on the host to start the sign-in.') : undefined,
			request && approvalUrl
				? awaitingApproval(h, {
						request,
						url: approvalUrl,
						size,
						onSubmitCode: (requestId, code) => MessagesMessage.RequestedSubmitCodeForm({ requestId, code }),
						onOpenUrl: (url) => MessagesMessage.ClickedOpenUrl({ url }),
					})
				: undefined,
		)
	},
})

const ActionMessage = UiSchema.TaggedEnum({
	ClickedSignIn: {},
	ClickedCancel: { requestId: Schema.String },
})

export const ProviderSignInActionProps = Schema.Struct({
	provider: ProviderSignInProviderSchema,
	request: Schema.NullOr(ProviderSignInRequestSchema),
	host: ProviderSignInHostSchema,
	isStarting: Schema.Boolean,
	hasWorkingSignIn: Schema.optional(Schema.Boolean),
	size: Schema.optional(SignInButtonSize),
})

export const ProviderSignInActionEvents = UiSchema.TaggedEnum({
	RequestedSignIn: {},
	RequestedCancel: { requestId: Schema.String },
})

const signInLabel = <Msg>(
	h: Html.H<Msg>,
	status: ProviderLoginStatus | 'idle',
	signIn: string,
	signedIn: boolean,
	size: SizeType,
) => {
	if (signedIn) {
		return [Icon(h, 'RefreshCw', RefreshCw, { class: ICON_SIZE[size] }), ' Sign in again']
	}
	return [status === 'failed' ? 'Try again' : signIn]
}

export const ProviderSignInAction = Html.component({
	name: 'ProviderSignInAction',
	props: ProviderSignInActionProps,
	model: Schema.Null,
	message: ActionMessage,
	events: ProviderSignInActionEvents,
}).make({
	init: () => null,
	update: {
		ClickedSignIn: ($) => $.emit(ProviderSignInActionEvents.RequestedSignIn()),
		ClickedCancel: ($, { requestId }) => $.emit(ProviderSignInActionEvents.RequestedCancel({ requestId })),
	},
	view: (h) => {
		const { provider, request, host, isStarting, hasWorkingSignIn = false, size = 'sm' } = h.props
		const status = request?.status ?? 'idle'
		const isActive = status === 'requested' || status === 'awaiting_approval'
		if (isActive && request) {
			return Button(h, { type: 'button', variant: 'ghost', size })
				.on('click', ActionMessage.ClickedCancel({ requestId: request.id }))
				.children('Cancel')
		}
		const signedIn = hasProviderSignIn(request?.status ?? null, hasWorkingSignIn)
		return Button(h, { type: 'button', variant: signedIn ? 'secondary' : 'default', size })
			.disabled(isStarting || host.state !== 'ready')
			.on('click', ActionMessage.ClickedSignIn())
			.children(signInLabel(h, status, PROVIDER_SIGN_IN_LABELS[provider].signIn, signedIn, size))
	},
})

export const ProviderSignInCardProps = Schema.Struct({
	provider: ProviderSignInProviderSchema,
	request: Schema.NullOr(ProviderSignInRequestSchema),
	// Card draws its own border, name and status. Inline renders only the body for a host panel.
	variant: Schema.Literals(['card', 'inline']),
	// Anything but `ready` disables the sign-in button and says why.
	host: ProviderSignInHostSchema,
	isStarting: Schema.Boolean,
	// The `children` slot is drawn under the actions, for a terminal fallback; pass true when the slot has content.
	hasChildren: Schema.optional(Schema.Boolean),
})

const CardMessage = UiSchema.TaggedEnum({
	RequestedSignInAction: {},
	RequestedCancelAction: { requestId: Schema.String },
	RequestedSubmitCodeMessages: { requestId: Schema.String, code: Schema.String },
	RequestedOpenUrlMessages: { url: Schema.String },
	ClickedOpenDaemonSettings: {},
})

export const ProviderSignInCard = Html.component({
	name: 'ProviderSignInCard',
	props: ProviderSignInCardProps,
	model: Schema.Null,
	message: CardMessage,
	events: ProviderSignInCardEvents,
	slots: ['children'],
}).make({
	init: () => null,
	update: {
		RequestedSignInAction: ($) => $.emit(ProviderSignInCardEvents.RequestedSignIn()),
		RequestedCancelAction: ($, { requestId }) => $.emit(ProviderSignInCardEvents.RequestedCancel({ requestId })),
		RequestedSubmitCodeMessages: ($, { requestId, code }) =>
			$.emit(ProviderSignInCardEvents.RequestedSubmitCode({ requestId, code })),
		RequestedOpenUrlMessages: ($, { url }) => $.emit(ProviderSignInCardEvents.RequestedOpenUrl({ url })),
		ClickedOpenDaemonSettings: ($) => $.emit(ProviderSignInCardEvents.RequestedOpenDaemonSettings()),
	},
	view: (h) => {
		const { provider, request, variant, host, isStarting, hasChildren } = h.props
		const labels = PROVIDER_SIGN_IN_LABELS[provider]
		const status = request?.status ?? 'idle'
		const tone = STATUS_TONES[status]
		const statusLabel = providerSignInStatusLabel(request)
		const blocked = host.state !== 'ready' && !request

		const body = [
			h.div.class('space-y-2 text-sm text-muted-foreground').children(
				status === 'succeeded' && request?.accountLabel
					? h.p.class('text-foreground').children(request.accountLabel)
					: undefined,
				ProviderSignInMessages(h, {
					props: { request },
					onEmit: {
						RequestedSubmitCode: ({ requestId, code }) =>
							CardMessage.RequestedSubmitCodeMessages({ requestId, code }),
						RequestedOpenUrl: ({ url }) => CardMessage.RequestedOpenUrlMessages({ url }),
					},
				}),
				host.state !== 'ready' && !request
					? h.p.class('text-xs').children(hostBlockedMessage(host))
					: undefined,
			),
			h.div.class('mt-3 flex items-center gap-2').children(
				ProviderSignInAction(h, {
					props: { provider, request, host, isStarting },
					onEmit: {
						RequestedSignIn: () => CardMessage.RequestedSignInAction(),
						RequestedCancel: ({ requestId }) => CardMessage.RequestedCancelAction({ requestId }),
					},
				}),
				blocked
					? Button(h, { type: 'button', variant: 'ghost', size: 'sm' })
							.on('click', CardMessage.ClickedOpenDaemonSettings())
							.children('Open host settings')
					: undefined,
			),
			hasChildren ? h.div.class('mt-3').children(h.slots.children) : undefined,
		]

		if (variant === 'inline') {
			return h.div.class('space-y-2').children(body)
		}

		return h.div
			.class(cn('min-w-0 rounded-md border p-3', tone.panel))
			.children(
				h.div
					.class('mb-2 flex items-center justify-between')
					.children(
						h.span.class('text-sm font-medium').children(labels.name),
						statusLabel
							? h.span.class(cn('text-[10px] uppercase tracking-wider', tone.badge)).children(statusLabel)
							: undefined,
					),
				body,
			)
	},
})
