import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type {
	PullRequestMutation,
	PullRequestMutationType,
} from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/mutate'
import {
	type CheckRowType,
	MERGE_METHODS,
	MergeMethod,
	type PullRequestMergeStateType,
	type PullRequestRowType,
} from '@humanlayer/streams/pr-status'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Textarea } from '@humanlayer/ui/components/textarea.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import { cn } from '@/lib/utils'

import {
	allowedMergeMethods,
	armedSentence,
	BUSY_LABELS,
	confirmLabel,
	confirmNote,
	deriveLifecycleLinks,
	deriveMergeRow,
	MERGE_METHOD_SHORT_LABELS,
	type MergeRowView,
	methodWritesCommit,
	prefilledCommitMessage,
} from './merge-row'

// `--terminal-success` has no `@theme` alias, so the green button stays an arbitrary value.
const PRIMARY_BUTTON =
	'border-[var(--terminal-success)] bg-[var(--terminal-success)]/15 text-[var(--terminal-success)] hover:bg-[var(--terminal-success)]/25 hover:text-[var(--terminal-success)]'
const DEFAULT_BUTTON =
	'border-muted-foreground/50 bg-transparent text-foreground hover:bg-accent/10 hover:border-accent hover:text-accent'
// The sidebar can be 200px wide, where GitHub's longer labels only fit on two lines.
const ROW_BUTTON = 'h-auto min-h-6 w-full whitespace-normal px-2 py-1 text-[11px] leading-tight'

const MergeIntentSchema = Schema.Literals(['merge', 'enable_auto_merge'])

const CommitMessage = Schema.Struct({ headline: Schema.String, body: Schema.String })
type CommitMessage = typeof CommitMessage.Type

const Reason = <Msg>(h: Html.H<Msg>, children: string) =>
	h.div
		.class('text-[10px] leading-snug text-muted-foreground')
		.attr('data-testid', 'merge-row-reason')
		.children(children)

const MethodPicker = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly method: MergeMethod
		readonly allowed: readonly MergeMethod[]
		readonly onPick: (method: MergeMethod) => Msg
	},
) =>
	h.div
		.attrs({ role: 'radiogroup', 'aria-label': 'Merge method' })
		.class('flex border border-border/70')
		.children(
			MERGE_METHODS.map((candidate) => {
				const isAllowed = input.allowed.includes(candidate)
				const isSelected = candidate === input.method
				return h.button
					.key(candidate)
					.attrs({ type: 'button', role: 'radio', 'aria-checked': String(isSelected) })
					.disabled(!isAllowed)
					.on('click', input.onPick(candidate))
					.class(
						cn(
							'flex-1 border-l border-border/70 py-1 font-mono text-[9px] uppercase tracking-wide text-muted-foreground first:border-l-0',
							isSelected && 'bg-[var(--terminal-success)]/12 text-[var(--terminal-success)]',
							!isAllowed && 'cursor-not-allowed line-through opacity-35',
						),
					)
					.children(MERGE_METHOD_SHORT_LABELS[candidate])
			}),
		)

export const PullRequestMergeConfirmProps = Schema.Struct({
	intent: MergeIntentSchema,
	pullRequest: opaque<PullRequestRowType>(),
	merge: opaque<PullRequestMergeStateType>(),
	method: MergeMethod,
})

export const PullRequestMergeConfirmModel = Schema.Struct({
	// Typed message per method, seeded from GitHub's until the user edits it.
	messages: Schema.Record(Schema.String, CommitMessage),
	showBody: Schema.Boolean,
})

export const PullRequestMergeConfirmMessage = UiSchema.TaggedEnum({
	PickedMethod: { method: MergeMethod },
	UpdatedHeadline: { headline: Schema.String },
	UpdatedBody: { body: Schema.String },
	ClickedExtendedDescription: {},
	ClickedConfirm: {},
	ClickedCancel: {},
})

export const PullRequestMergeConfirmEvents = UiSchema.TaggedEnum({
	PickedMethod: { method: MergeMethod },
	Confirmed: { mutation: opaque<PullRequestMutation>() },
	Cancelled: {},
})

const messageOf = (
	props: typeof PullRequestMergeConfirmProps.Type,
	model: typeof PullRequestMergeConfirmModel.Type,
): CommitMessage | null =>
	methodWritesCommit(props.method)
		? (model.messages[props.method] ?? prefilledCommitMessage(props.merge, props.method))
		: null

const MergeConfirmDef = Html.component({
	name: 'PullRequestMergeConfirm',
	props: PullRequestMergeConfirmProps,
	model: PullRequestMergeConfirmModel,
	message: PullRequestMergeConfirmMessage,
	events: PullRequestMergeConfirmEvents,
})

const MergeConfirm = MergeConfirmDef.make({
	init: () => ({ messages: {}, showBody: false }),
	update: {
		// Switching method re-seeds GitHub's message for it, and the extended description folds again.
		PickedMethod: ($, { method }) =>
			method === $.props.method
				? $.emit(PullRequestMergeConfirmEvents.PickedMethod({ method }))
				: $.evolve({ showBody: false }).emit(PullRequestMergeConfirmEvents.PickedMethod({ method })),
		UpdatedHeadline: ($, { headline }) => {
			const message = messageOf($.props, $.model)
			return message === null
				? $.model
				: $.evolve({
						messages: (messages) => ({ ...messages, [$.props.method]: { headline, body: message.body } }),
					})
		},
		UpdatedBody: ($, { body }) => {
			const message = messageOf($.props, $.model)
			return message === null
				? $.model
				: $.evolve({
						messages: (messages) => ({
							...messages,
							[$.props.method]: { headline: message.headline, body },
						}),
					})
		},
		ClickedExtendedDescription: ($) => $.evolve({ showBody: true }),
		ClickedConfirm: ($) => {
			const { intent, method, pullRequest } = $.props
			const message = messageOf($.props, $.model)
			const commit = message ? { commitHeadline: message.headline, commitBody: message.body } : {}
			const mutation: PullRequestMutation =
				intent === 'merge'
					? { type: 'merge', method, expectedHeadSha: pullRequest.headSha, ...commit }
					: { type: 'enable_auto_merge', method, ...commit }
			return $.emit(PullRequestMergeConfirmEvents.Confirmed({ mutation }))
		},
		ClickedCancel: ($) => $.emit(PullRequestMergeConfirmEvents.Cancelled()),
	},
	view: (h, model) => {
		const { intent, pullRequest, merge, method } = h.props
		const message = messageOf(h.props, model)
		return h.div
			.class('flex flex-col gap-1.5 border border-[var(--terminal-success)] bg-[var(--terminal-success)]/5 p-1.5')
			.attr('data-testid', 'merge-confirm')
			.children(
				MethodPicker(h, {
					method,
					allowed: allowedMergeMethods(merge),
					onPick: (picked) => PullRequestMergeConfirmMessage.PickedMethod({ method: picked }),
				}),
				message
					? [
							h.label.class('flex flex-col gap-0.5').children(
								h.span
									.class('font-mono text-[9px] uppercase tracking-wide text-muted-foreground')
									.children('Commit message'),
								// The primitive sets `md:text-sm`, which outranks an unprefixed size at this width.
								Input(h, { class: 'h-6 px-1.5 text-[10px] md:text-[10px]' })
									.value(message.headline)
									.on('input', ({ value }) =>
										PullRequestMergeConfirmMessage.UpdatedHeadline({ headline: value }),
									)
									.attr('aria-label', 'Commit message'),
							),
							model.showBody
								? Textarea(h, {
										class: 'min-h-16 rounded-none border-border bg-background px-1.5 py-1 font-mono text-[10px] md:text-[10px]',
									})
										.value(message.body)
										.on('input', ({ value }) =>
											PullRequestMergeConfirmMessage.UpdatedBody({ body: value }),
										)
										.attr('aria-label', 'Extended description')
								: h.button
										.attr('type', 'button')
										.on('click', PullRequestMergeConfirmMessage.ClickedExtendedDescription())
										.class('self-start font-mono text-[9px] text-accent hover:underline')
										.children('+ extended description'),
						]
					: null,
				Reason(
					h,
					confirmNote({ intent, method, commitCount: merge.commitCount, baseRef: pullRequest.baseRef }),
				),
				h.div.class('flex gap-1').children(
					Button(h, { size: 'xs', class: cn(ROW_BUTTON, PRIMARY_BUTTON, 'flex-[2]') })
						.on('click', PullRequestMergeConfirmMessage.ClickedConfirm())
						.children(confirmLabel(intent, method)),
					Button(h, { size: 'xs', variant: 'ghost', class: cn(ROW_BUTTON, 'flex-1') })
						.on('click', PullRequestMergeConfirmMessage.ClickedCancel())
						.children('Cancel'),
				),
			)
	},
})

export const PullRequestMergeRowProps = Schema.Struct({
	pullRequest: opaque<PullRequestRowType>(),
	/** The row's merge state; the row renders nothing until a panel query has filled it. */
	merge: opaque<PullRequestMergeStateType>(),
	checks: opaque<CheckRowType[]>(),
	method: MergeMethod,
	/** The mutation in flight, or null. The row is inert while one is. */
	busy: opaque<PullRequestMutationType | null>(),
	/** What GitHub or the server said when the last mutation failed, or null. */
	error: Schema.NullOr(Schema.String),
})

export const PullRequestMergeRowModel = Schema.Struct({ confirming: Schema.NullOr(MergeIntentSchema) })

export const PullRequestMergeRowMessage = UiSchema.TaggedEnum({
	PressedMergeButton: { intent: MergeIntentSchema },
	ClickedUpdateBranch: {},
	ClickedReadyForReview: {},
	ClickedDisableAutoMerge: {},
	ClickedConvertToDraft: {},
	ClickedClose: {},
	ClickedReopen: {},
	PickedConfirmMethod: { method: MergeMethod },
	ConfirmedMerge: { mutation: opaque<PullRequestMutation>() },
	CancelledMerge: {},
})

export type PullRequestMergeRowMessage = typeof PullRequestMergeRowMessage.Type

export const PullRequestMergeRowEvents = UiSchema.TaggedEnum({
	PickedMethod: { method: MergeMethod },
	RequestedMutation: { mutation: opaque<PullRequestMutation>() },
})

const DraftControl = <Msg>(h: Html.H<Msg>, input: { readonly reason: string; readonly onReady: Msg }) => [
	Button(h, { size: 'xs', class: cn(ROW_BUTTON, DEFAULT_BUTTON) })
		.on('click', input.onReady)
		.children('Ready for review'),
	Reason(h, input.reason),
]

const ArmedControl = <Msg>(
	h: Html.H<Msg>,
	input: { readonly view: Extract<MergeRowView, { kind: 'armed' }>; readonly onDisable: Msg },
) =>
	h.div
		.class('flex items-center gap-2 border border-border/70 px-2 py-1 text-[10px] leading-snug')
		.attr('data-testid', 'merge-row-armed')
		.children(
			h.span
				.class('min-w-0 flex-1')
				.children(
					armedSentence(input.view.method),
					input.view.enabledByLogin
						? h.span
								.class('block font-mono text-[9px] text-muted-foreground')
								.children(`armed by @${input.view.enabledByLogin}`)
						: null,
				),
			input.view.canDisable
				? Button(h, { size: 'xs', variant: 'ghost', class: 'h-5 shrink-0 px-1.5 text-[9px]' })
						.on('click', input.onDisable)
						.children('Disable')
				: null,
		)

const ButtonControl = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly view: Extract<MergeRowView, { kind: 'button' }>
		readonly baseRef: string
		readonly onUpdateBranch: Msg
		readonly onPress: Msg
	},
) => [
	input.view.canUpdateBranch
		? Button(h, { size: 'xs', variant: 'outline', class: ROW_BUTTON })
				.on('click', input.onUpdateBranch)
				.children(`Update branch from ${input.baseRef}`)
		: null,
	Button(h, { size: 'xs', class: cn(ROW_BUTTON, input.view.primary ? PRIMARY_BUTTON : DEFAULT_BUTTON) })
		.disabled(!input.view.enabled)
		.on('click', input.onPress)
		.attr('data-testid', 'merge-row-button')
		.children(input.view.label),
	input.view.reason ? Reason(h, input.view.reason) : null,
]

/**
 * GitHub's merge button at the bottom of the panel, with its label, colour and enabled rules,
 * the auto-merge form of it, the armed sentence, the draft row, and the lifecycle links under
 * it. Nothing is optimistic: the row re-derives from the stream once the write has landed.
 */
export const PullRequestMergeRow = Html.component({
	name: 'PullRequestMergeRow',
	props: PullRequestMergeRowProps,
	model: PullRequestMergeRowModel,
	message: PullRequestMergeRowMessage,
	events: PullRequestMergeRowEvents,
}).make({
	init: () => ({ confirming: null }),
	update: {
		PressedMergeButton: ($, { intent }) => $.evolve({ confirming: intent }),
		ClickedUpdateBranch: ($) =>
			$.evolve({ confirming: null }).emit(
				PullRequestMergeRowEvents.RequestedMutation({
					mutation: { type: 'update_branch', expectedHeadSha: $.props.pullRequest.headSha },
				}),
			),
		ClickedReadyForReview: ($) =>
			$.evolve({ confirming: null }).emit(
				PullRequestMergeRowEvents.RequestedMutation({ mutation: { type: 'ready_for_review' } }),
			),
		ClickedDisableAutoMerge: ($) =>
			$.evolve({ confirming: null }).emit(
				PullRequestMergeRowEvents.RequestedMutation({ mutation: { type: 'disable_auto_merge' } }),
			),
		ClickedConvertToDraft: ($) =>
			$.evolve({ confirming: null }).emit(
				PullRequestMergeRowEvents.RequestedMutation({ mutation: { type: 'convert_to_draft' } }),
			),
		ClickedClose: ($) =>
			$.evolve({ confirming: null }).emit(
				PullRequestMergeRowEvents.RequestedMutation({ mutation: { type: 'close' } }),
			),
		ClickedReopen: ($) =>
			$.evolve({ confirming: null }).emit(
				PullRequestMergeRowEvents.RequestedMutation({ mutation: { type: 'reopen' } }),
			),
		PickedConfirmMethod: ($, { method }) => $.emit(PullRequestMergeRowEvents.PickedMethod({ method })),
		ConfirmedMerge: ($, { mutation }) =>
			$.evolve({ confirming: null }).emit(PullRequestMergeRowEvents.RequestedMutation({ mutation })),
		CancelledMerge: ($) => $.evolve({ confirming: null }),
	},
	view: (h, model) => {
		const { pullRequest, merge, checks, method, busy, error } = h.props
		const view = deriveMergeRow({ pullRequest, merge, checks, method })
		const links = deriveLifecycleLinks(pullRequest)
		const isBusy = busy !== null

		const link = (label: string, onClick: PullRequestMergeRowMessage) =>
			h.button
				.key(label)
				.attr('type', 'button')
				.disabled(isBusy)
				.on('click', onClick)
				.class(
					'font-mono text-[9px] uppercase tracking-wider text-muted-foreground hover:text-accent disabled:cursor-not-allowed disabled:opacity-50',
				)
				.children(label)

		const control = () => {
			if (busy) {
				return Button(h, { size: 'xs', class: cn(ROW_BUTTON, DEFAULT_BUTTON) })
					.disabled(true)
					.attr('data-testid', 'merge-row-busy')
					.children(BUSY_LABELS[busy])
			}
			if (view.kind === 'hidden') {
				return null
			}
			if (view.kind === 'draft') {
				return DraftControl(h, {
					reason: view.reason,
					onReady: PullRequestMergeRowMessage.ClickedReadyForReview(),
				})
			}
			if (view.kind === 'armed') {
				return ArmedControl(h, { view, onDisable: PullRequestMergeRowMessage.ClickedDisableAutoMerge() })
			}
			if (model.confirming) {
				return MergeConfirm(h, {
					props: { intent: model.confirming, pullRequest, merge, method },
					onEmit: {
						PickedMethod: ({ method: picked }) =>
							PullRequestMergeRowMessage.PickedConfirmMethod({ method: picked }),
						Confirmed: ({ mutation }) => PullRequestMergeRowMessage.ConfirmedMerge({ mutation }),
						Cancelled: () => PullRequestMergeRowMessage.CancelledMerge(),
					},
				})
			}
			return ButtonControl(h, {
				view,
				baseRef: pullRequest.baseRef,
				onUpdateBranch: PullRequestMergeRowMessage.ClickedUpdateBranch(),
				onPress: PullRequestMergeRowMessage.PressedMergeButton({ intent: view.intent }),
			})
		}

		return h.div
			.class('flex flex-col gap-1.5 px-1 pb-2 pt-1')
			.attr('data-testid', 'pull-request-merge-row')
			.children(
				control(),
				error
					? h.div.attr('role', 'alert').class('text-[10px] leading-snug text-destructive').children(error)
					: null,
				links.close || links.reopen
					? h.div
							.class('flex justify-center gap-3 border-t border-border/40 pt-1.5')
							.children(
								links.convertToDraft
									? link('convert to draft', PullRequestMergeRowMessage.ClickedConvertToDraft())
									: null,
								links.close
									? link('close pull request', PullRequestMergeRowMessage.ClickedClose())
									: null,
								links.reopen
									? link('reopen pull request', PullRequestMergeRowMessage.ClickedReopen())
									: null,
							)
					: null,
			)
	},
})
