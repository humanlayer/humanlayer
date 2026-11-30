import { Command, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { type PermissionUpdate, parseSuggestions } from '@humanlayer/db/zodschemas/permission-update'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'
import { FileText, ListChecks, MessageCircle, SquareTerminal } from 'lucide'

import { readApi } from '@/effect-ui/query.ui'
import { Prose } from '@/minimalist/components/Prose.ui'
import { DiffCard } from '@/minimalist/components/Steps.ui'
import { basename, text } from '@/minimalist/lib/format'
import { isEditTool } from '@/minimalist/lib/tools'
import { normalizeToolName } from '@/minimalist/lib/transcript'

/** The fields of a synced approvals row this card reads. */
export type PendingApproval = {
	id: string
	tool_name: string | null
	tool_input: unknown
	tool_use_id: string | null
	suggestions: unknown
}

type Question = {
	question: string
	header?: string
	multiSelect?: boolean
	options: Array<{ label: string; description?: string }>
}

function readQuestions(input: unknown): Question[] {
	// SAFETY: the daemon stores the AskUserQuestion tool input as an object; anything else reads as no questions.
	const questions = (input as { questions?: unknown } | null)?.questions
	if (!Array.isArray(questions)) {
		return []
	}
	return questions.filter(
		(question): question is Question =>
			// SAFETY: an object that passed the checks before the `as` is read for its `question` field only.
			typeof question === 'object' && question !== null && typeof (question as Question).question === 'string',
	)
}

const inputOf = (approval: PendingApproval): Record<string, unknown> =>
	// SAFETY: a tool's input is a JSON object; a missing one reads as empty.
	(approval.tool_input ?? {}) as Record<string, unknown>

/** Describe a standing "always allow" rule in words, e.g. `Bash(bun test:*)`. */
function ruleText(suggestions: PermissionUpdate[] | undefined): string | null {
	const rule = suggestions?.find((update) => update.type === 'addRules')
	if (!rule || rule.type !== 'addRules') {
		return null
	}
	const first = rule.rules[0]
	if (!first) {
		return null
	}
	return first.ruleContent ? first.ruleContent : first.toolName
}

/** Past this many lines, or characters for one long wrapped line, the block starts collapsed. */
const COLLAPSED_LINES = 8
const COLLAPSED_CHARS = 600

const SEND_FAILED = 'Could not send your answer. The agent is still waiting.'

export const AskCardProps = Schema.Struct({ approval: opaque<PendingApproval>(), total: Schema.Number })

export const AskCardModel = Schema.Struct({
	sending: Schema.Boolean,
	resolved: Schema.Boolean,
	// The tool input block shows all of a long value.
	expanded: Schema.Boolean,
	// The question on screen, the labels picked for each question, and the free text for the current one.
	index: Schema.Number,
	answers: Schema.Record(Schema.String, Schema.Array(Schema.String)),
	other: Schema.String,
})
type AskCardModel = typeof AskCardModel.Type

export const AskCardEvents = UiSchema.TaggedEnum({
	RequestedDenyWithFeedback: { approvalId: Schema.String, what: Schema.String },
	RequestedToast: { text: Schema.String },
})

export const AskCardMessage = UiSchema.TaggedEnum({
	// Approve is the button and Enter on the card; Deny the button and D.
	RequestedApprove: {},
	RequestedDeny: {},
	RequestedAlwaysAllow: {},
	RequestedPlanFeedback: {},
	ClickedToggleInput: {},
	ToggledOption: { index: Schema.Number },
	UpdatedOther: { text: Schema.String },
	RequestedNext: {},
	RequestedToastProse: { text: Schema.String },
	SucceededResolveApproval: {},
	FailedResolveApproval: {},
})
type AskCardMessage = typeof AskCardMessage.Type

// A key the card heard that it acts on.
type CardKey =
	| { readonly kind: 'approve' }
	| { readonly kind: 'deny' }
	| { readonly kind: 'option'; readonly index: number }
	| { readonly kind: 'next' }

const keyMessage = (key: CardKey): AskCardMessage => {
	switch (key.kind) {
		case 'approve':
			return AskCardMessage.RequestedApprove()
		case 'deny':
			return AskCardMessage.RequestedDeny()
		case 'option':
			return AskCardMessage.ToggledOption({ index: key.index })
		case 'next':
			return AskCardMessage.RequestedNext()
	}
}

// Takes focus when the card appears, unless you are partway through a message, so single-key shortcuts act on the card
// and nowhere else; then the card's keys. They need the event's target, which a handler does not get, so they are one mount.
export const CardKeys = Mount.makeStream(
	'CardKeys',
	{
		args: {
			keys: Schema.Literals(['none', 'approval', 'question']),
			busy: Schema.Boolean,
			optionCount: Schema.Number,
			canContinue: Schema.Boolean,
		},
	},
	(card: HTMLElement, args, changes) =>
		Stream.callback<CardKey>(
			Effect.fnUntraced(function* (queue) {
				let current = args
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						current = next
					}),
				).pipe(Effect.forkScoped)

				yield* Effect.sync(() => {
					const active = document.activeElement
					const typing =
						(active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) &&
						active.value.trim().length > 0
					if (!typing) {
						card.focus({ preventScroll: true })
					}
				})

				const onKeyDown = (event: KeyboardEvent) => {
					const { keys, busy, optionCount, canContinue } = current
					if (keys === 'approval') {
						if (busy || event.target !== card) {
							return
						}
						if (event.metaKey || event.ctrlKey || event.altKey) {
							return
						}
						if (event.key === 'Enter') {
							event.preventDefault()
							Queue.offerUnsafe(queue, { kind: 'approve' })
						}
						if (event.key.toLowerCase() === 'd') {
							event.preventDefault()
							Queue.offerUnsafe(queue, { kind: 'deny' })
						}
						return
					}
					if (keys === 'question') {
						if (
							busy ||
							event.target instanceof HTMLInputElement ||
							event.metaKey ||
							event.ctrlKey ||
							event.altKey
						) {
							return
						}
						const digit = Number(event.key)
						if (Number.isInteger(digit) && digit >= 1 && digit <= optionCount) {
							event.preventDefault()
							Queue.offerUnsafe(queue, { kind: 'option', index: digit - 1 })
						} else if (event.key === 'Enter' && canContinue) {
							event.preventDefault()
							Queue.offerUnsafe(queue, { kind: 'next' })
						}
					}
				}

				yield* Effect.acquireRelease(
					Effect.sync(() => card.addEventListener('keydown', onKeyDown)),
					() => Effect.sync(() => card.removeEventListener('keydown', onKeyDown)),
				)
			}),
		),
)

export const ResolveApproval = Command.make(
	'app/minimalist/ResolveApproval',
	{
		args: {
			approvalId: Schema.String,
			decision: Schema.Literals(['approve', 'deny']),
			comment: Schema.optional(Schema.String),
			applied: Schema.optional(opaque<PermissionUpdate[]>()),
		},
	},
	({ approvalId, decision, comment, applied }) =>
		Effect.tryPromise(() =>
			readApi().client.approvals.resolve({ approvalId, decision, comment, appliedSuggestions: applied }),
		).pipe(
			Effect.match({
				onSuccess: () => AskCardMessage.SucceededResolveApproval(),
				onFailure: () => AskCardMessage.FailedResolveApproval(),
			}),
		),
)

const isBusy = (model: AskCardModel) => model.sending || model.resolved

// What Deny asks the agent about: the edit or the command.
const denyTarget = (approval: PendingApproval): string => {
	const input = inputOf(approval)
	return isEditTool(approval.tool_name ?? '') ? `edit to ${basename(text(input.file_path, input.path))}` : 'command'
}

const answerText = (questions: Question[], model: AskCardModel): string => {
	// The daemon has no native answer path yet; the answers go back as the tool's feedback.
	const lines = questions.map((item, itemIndex) => {
		const picked = model.answers[String(itemIndex)] ?? []
		const extra = itemIndex === model.index && model.other.trim() ? [model.other.trim()] : []
		return `${item.question}\n→ ${[...picked, ...extra].join(', ') || '(skipped)'}`
	})
	return `The user answered your questions:\n\n${lines.join('\n\n')}`
}

type AskHtml = Html.H<AskCardMessage>

const ToolInputBlock = (h: AskHtml, input: { value: string; label: string; open: boolean }) => {
	const { value, label, open } = input
	const long = value.split('\n').length > COLLAPSED_LINES || value.length > COLLAPSED_CHARS
	return h.div.class('ask-input').children(
		h.pre.class(long && !open ? 'collapsed' : undefined).children(value),
		long
			? h.button
					.attrs({
						type: 'button',
						'aria-expanded': String(open),
						'aria-label': open ? `Show less of the ${label}` : `Show the full ${label}`,
					})
					.class('linkbtn')
					.on('click', AskCardMessage.ClickedToggleInput())
					.children(open ? 'Show less' : 'Show more')
			: null,
	)
}

const keysOf = (keys: 'none' | 'approval' | 'question', busy: boolean, optionCount = 0, canContinue = false) =>
	CardKeys({ keys, busy, optionCount, canContinue }).pipe(Mount.map(keyMessage))

const QuestionCard = (h: AskHtml, model: AskCardModel, questions: Question[], busy: boolean) => {
	const question = questions[model.index]
	if (!question) {
		return h.text('')
	}
	const selected = model.answers[String(model.index)] ?? []
	const isLast = model.index === questions.length - 1
	const canContinue = !busy && (selected.length > 0 || model.other.trim().length > 0)
	return h.div
		.class('ask')
		.attrs({ role: 'group', 'aria-label': 'Question from the agent', tabindex: '-1' })
		.onMount(keysOf('question', busy, question.options.length, canContinue))
		.children(
			h.div
				.key('q')
				.class('q')
				.children(
					Icon(h, 'MessageCircle', MessageCircle, { class: 'i sm', strokeWidth: 1.6 }),
					question.question,
				),
			question.header ? h.div.key('sub').class('sub').children(question.header) : null,
			...question.options.map((option, optionIndex) =>
				h.button
					.key(`option-${option.label}`)
					.attrs({ type: 'button', 'aria-pressed': String(selected.includes(option.label)) })
					.class(`opt ${selected.includes(option.label) ? 'sel' : ''}`)
					.on('click', AskCardMessage.ToggledOption({ index: optionIndex }))
					.children(
						h.span.class('n').children(String(optionIndex + 1)),
						h.div.children(
							h.div.children(option.label),
							option.description ? h.div.class('d').children(option.description) : null,
						),
					),
			),
			h.div
				.key('other')
				.class('opt other')
				.children(
					h.span.class('n').children(String(question.options.length + 1)),
					h.input
						.attrs({ 'aria-label': 'Your own answer', placeholder: 'Something else' })
						.value(model.other)
						.on('input', ({ value }) => AskCardMessage.UpdatedOther({ text: value })),
				),
			h.div
				.key('acts')
				.class('acts')
				.children(
					questions.length > 1
						? h.span
								.key('count')
								.class('muted')
								.children(`${model.index + 1} of ${questions.length} questions`)
						: null,
					h.span.key('sp').class('sp'),
					h.button
						.key('next')
						.attrs({ type: 'button' })
						.class('btn primary')
						.disabled(!canContinue)
						.on('click', AskCardMessage.RequestedNext())
						.children(isLast ? 'Answer' : 'Next', h.span.class('kbd inv').children('⏎')),
				),
		)
}

const PlanCard = (h: AskHtml, input: Record<string, unknown>, busy: boolean) =>
	h.div
		.class('ask')
		.attrs({ role: 'group', 'aria-label': 'Plan review', tabindex: '-1' })
		.onMount(keysOf('none', busy))
		.children(
			h.div
				.class('q')
				.children(
					Icon(h, 'ListChecks', ListChecks, { class: 'i sm', strokeWidth: 1.6 }),
					'Ready to build this plan?',
				),
			h.div.class('plan').children(
				Prose(h, {
					props: { text: text(input.plan) },
					onEmit: {
						RequestedToast: ({ text: toast }) => AskCardMessage.RequestedToastProse({ text: toast }),
					},
				}),
			),
			h.div
				.class('acts')
				.children(
					h.button
						.attrs({ type: 'button' })
						.class('btn')
						.disabled(busy)
						.on('click', AskCardMessage.RequestedPlanFeedback())
						.children('Keep planning'),
					h.span.class('sp'),
					h.button
						.attrs({ type: 'button' })
						.class('btn primary')
						.disabled(busy)
						.on('click', AskCardMessage.RequestedApprove())
						.children('Build it'),
				),
		)

/**
 * Everything the agent waits on docks here, above the composer: tool approvals, AskUserQuestion, and plan review. One
 * pending item at a time, oldest first. A toast to show comes back as `RequestedToast`, and Deny and Keep planning as
 * `RequestedDenyWithFeedback`. Key it by the approval's id: a card keeps its answers.
 *   AskCard(h, { key: approval.id, props: { approval, total }, onEmit: { RequestedDenyWithFeedback: ..., RequestedToast: ... } })
 */
export const AskCard = Html.component({
	name: 'AskCard',
	props: AskCardProps,
	model: AskCardModel,
	message: AskCardMessage,
	events: AskCardEvents,
	restore: false,
}).make({
	init: () => ({ sending: false, resolved: false, expanded: false, index: 0, answers: {}, other: '' }),
	update: {
		RequestedApprove: ($) =>
			isBusy($.model)
				? $.model
				: $.evolve({ sending: true }).run(
						ResolveApproval.make({ approvalId: $.props.approval.id, decision: 'approve' }),
					),
		RequestedAlwaysAllow: ($) =>
			isBusy($.model)
				? $.model
				: $.evolve({ sending: true }).run(
						ResolveApproval.make({
							approvalId: $.props.approval.id,
							decision: 'approve',
							applied: parseSuggestions($.props.approval.suggestions),
						}),
					),
		RequestedDeny: ($) =>
			$.emit(
				AskCardEvents.RequestedDenyWithFeedback({
					approvalId: $.props.approval.id,
					what: denyTarget($.props.approval),
				}),
			),
		RequestedPlanFeedback: ($) =>
			$.emit(AskCardEvents.RequestedDenyWithFeedback({ approvalId: $.props.approval.id, what: 'the plan' })),
		ClickedToggleInput: ($) => $.evolve({ expanded: (open) => !open }),
		ToggledOption: ($, { index }) => {
			const question = readQuestions(inputOf($.props.approval))[$.model.index]
			const label = question?.options[index]?.label
			if (!question || label === undefined) {
				return $.model
			}
			const selected = $.model.answers[String($.model.index)] ?? []
			const next = question.multiSelect
				? selected.includes(label)
					? selected.filter((item) => item !== label)
					: [...selected, label]
				: [label]
			return $.evolve({ answers: (answers) => ({ ...answers, [String($.model.index)]: next }) })
		},
		UpdatedOther: ($, { text: other }) => $.evolve({ other }),
		RequestedNext: ($) => {
			const questions = readQuestions($.props.approval.tool_input ?? {})
			const selected = $.model.answers[String($.model.index)] ?? []
			if (isBusy($.model) || !(selected.length > 0 || $.model.other.trim().length > 0)) {
				return $.model
			}
			if ($.model.index !== questions.length - 1) {
				return $.evolve({ index: (index) => index + 1 })
			}
			return $.evolve({ sending: true }).run(
				ResolveApproval.make({
					approvalId: $.props.approval.id,
					decision: 'deny',
					comment: answerText(questions, $.model),
				}),
			)
		},
		RequestedToastProse: ($, { text: toast }) => $.emit(AskCardEvents.RequestedToast({ text: toast })),
		SucceededResolveApproval: ($) => $.evolve({ resolved: true, sending: false }),
		FailedResolveApproval: ($) =>
			$.evolve({ sending: false }).emit(AskCardEvents.RequestedToast({ text: SEND_FAILED })),
	},
	view: (h, model) => {
		const { approval, total } = h.props
		const busy = isBusy(model)
		const name = normalizeToolName(approval.tool_name ?? '')
		const input = inputOf(approval)
		if (name === 'askuserquestion') {
			return QuestionCard(h, model, readQuestions(input), busy)
		}
		if (name === 'exitplanmode') {
			return PlanCard(h, input, busy)
		}

		const isEdit = isEditTool(approval.tool_name ?? '')
		const target = text(input.file_path, input.path)
		const suggestions = parseSuggestions(approval.suggestions)
		const rule = ruleText(suggestions)
		const allowLabel =
			rule === text(input.command)
				? ['Always allow this command']
				: ['Always allow ', h.span.class('mono').children(rule ?? '')]
		const heading = () => {
			if (name === 'bash') {
				return ['Run this command?']
			}
			if (isEdit) {
				return ['Edit ', h.span.class('mono').children(basename(target)), '?']
			}
			return ['Use ', h.span.class('mono').children(approval.tool_name ?? ''), '?']
		}
		return h.div
			.class('ask')
			.attrs({ role: 'group', 'aria-label': 'Tool approval', tabindex: '-1' })
			.onMount(keysOf('approval', busy))
			.children(
				h.div
					.key('q')
					.class('q')
					.children(
						isEdit
							? Icon(h, 'FileText', FileText, { class: 'i sm', strokeWidth: 1.6 })
							: Icon(h, 'SquareTerminal', SquareTerminal, { class: 'i sm', strokeWidth: 1.6 }),
						...heading(),
						total > 1 ? h.span.class('muted').children(`· 1 of ${total}`) : null,
					),
				name === 'bash'
					? ToolInputBlock(h, { value: text(input.command), label: 'command', open: model.expanded })
					: null,
				isEdit
					? DiffCard(h, {
							step: {
								kind: 'tool',
								id: approval.id,
								toolCallId: approval.tool_use_id ?? approval.id,
								name: approval.tool_name ?? 'Edit',
								input,
								result: null,
								isError: false,
								approvalStatus: 'pending',
								approvalId: approval.id,
								startedAt: 0,
								endedAt: null,
								children: [],
							},
						})
					: null,
				name !== 'bash' && !isEdit
					? ToolInputBlock(h, {
							value: JSON.stringify(input, null, 2),
							label: 'tool input',
							open: model.expanded,
						})
					: null,
				h.div
					.key('acts')
					.class('acts')
					.children(
						h.button
							.key('deny')
							.attrs({ type: 'button' })
							.class('btn')
							.disabled(busy)
							.on('click', AskCardMessage.RequestedDeny())
							.children('Deny', h.span.class('kbd').children('D')),
						h.span.key('sp').class('sp'),
						rule && suggestions
							? h.button
									.key('allow')
									.attrs({ type: 'button', title: `Always allow ${rule}` })
									.class('btn allow')
									.disabled(busy)
									.on('click', AskCardMessage.RequestedAlwaysAllow())
									.children(...allowLabel)
							: null,
						h.button
							.key('approve')
							.attrs({ type: 'button' })
							.class('btn primary')
							.disabled(busy)
							.on('click', AskCardMessage.RequestedApprove())
							.children('Approve', h.span.class('kbd inv').children('⏎')),
					),
			)
	},
})
