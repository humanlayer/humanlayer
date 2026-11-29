import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { CheckRowType } from '@humanlayer/streams/pr-status'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { ExternalLink } from 'lucide'

import { cn } from '@/lib/utils'

import { type CheckGroupKind, type CheckGroups, formatCheckDuration, groupChecks } from './check-groups'

// `--terminal-success` and `-warning` have no `@theme` alias, so these stay arbitrary values.
const GROUP_TEXT: Record<CheckGroupKind, string> = {
	failed: 'text-[var(--terminal-error)]',
	running: 'text-[var(--terminal-warning)]',
	passed: 'text-[var(--terminal-success)]',
}

const GROUP_BAR: Record<CheckGroupKind, string> = {
	failed: 'bg-[var(--terminal-error)]',
	running: 'bg-[var(--terminal-warning)]',
	passed: 'bg-[var(--terminal-success)]',
}

const ROLLUP_SURFACE: Record<CheckGroupKind, string> = {
	failed: 'border-l-[var(--terminal-error)] bg-[var(--terminal-error)]/6',
	running: 'border-l-[var(--terminal-warning)] bg-[var(--terminal-warning)]/6',
	passed: 'border-l-[var(--terminal-success)] bg-[var(--terminal-success)]/6',
}

const GROUP_ORDER = ['failed', 'running', 'passed'] as const

const GROUP_LABELS: Record<CheckGroupKind, string> = {
	failed: 'failed',
	running: 'running',
	passed: 'passed',
}

const ROLLUP_LABELS: Record<CheckGroupKind, string> = {
	failed: 'checks failing',
	running: 'checks running',
	passed: 'checks passing',
}

const SEND_LABELS = {
	send: { one: 'Send to Agent', all: 'Send all failing to Agent' },
	queue: { one: 'Send to Agent', all: 'Send all failing to Agent' },
	copy: { one: 'Copy prompt', all: 'Copy all failing' },
} as const

const rollupKindOf = (groups: CheckGroups): CheckGroupKind => {
	if (groups.failed.length > 0) {
		return 'failed'
	}
	if (groups.running.length > 0) {
		return 'running'
	}
	return 'passed'
}

const GroupKind = Schema.Literals(GROUP_ORDER)

const CheckSelectionSchema = Schema.NullOr(Schema.Array(Schema.String))

/**
 * What a control that emits a prompt needs to know: whether the session's agent takes it now,
 * later, or not at all, and which press is in flight so that one can say so. The press itself is
 * the `RequestedSendChecks` event.
 */
export const CheckDeliveryProps = Schema.Struct({
	kind: Schema.Literals(['send', 'queue', 'copy']),
	pending: Schema.Boolean,
	pendingSelection: Schema.optional(CheckSelectionSchema),
	error: Schema.NullOr(Schema.String),
})

type CheckDelivery = typeof CheckDeliveryProps.Type
type CheckSelection = typeof CheckSelectionSchema.Type

export const PullRequestChecksBlockProps = Schema.Struct({
	checks: opaque<readonly CheckRowType[]>(),
	/** Absent where there is no session to prompt, as on a task page: no send control renders. */
	delivery: Schema.optional(Schema.NullOr(CheckDeliveryProps)),
})

export const PullRequestChecksBlockModel = Schema.Struct({
	open: Schema.Struct({ failed: Schema.Boolean, running: Schema.Boolean, passed: Schema.Boolean }),
})

export const PullRequestChecksBlockMessage = UiSchema.TaggedEnum({
	ToggledGroup: { group: GroupKind },
	ClickedSendChecks: { selection: CheckSelectionSchema },
})

export const PullRequestChecksBlockEvents = UiSchema.TaggedEnum({
	RequestedSendChecks: { selection: CheckSelectionSchema },
})

type Message = typeof PullRequestChecksBlockMessage.Type
type H = Html.H<Message>

const sameSelection = (a: CheckSelection, b: CheckSelection): boolean =>
	a === null || b === null ? a === b : a.length === b.length && a.every((name, index) => name === b[index])

const isSelectionPending = (delivery: CheckDelivery, selection: CheckSelection): boolean =>
	delivery.pending && delivery.pendingSelection !== undefined && sameSelection(delivery.pendingSelection, selection)

const CheckStateIcon = (h: H, group: CheckGroupKind) => {
	if (group === 'running') {
		return SyncGridAnimation(h, {
			variant: 'ring',
			synchronized: true,
			size: 'xs',
			class: cn('shrink-0', GROUP_TEXT.running),
		}).attr('aria-hidden', 'true')
	}
	return h.span
		.attr('aria-hidden', 'true')
		.class(cn('w-2.5 shrink-0 text-center font-mono text-[10px]', GROUP_TEXT[group]))
		.children(group === 'failed' ? '✕' : '✓')
}

const SendChecksButton = (
	h: H,
	input: { delivery: CheckDelivery; selection: CheckSelection; label: string; ariaLabel: string },
) =>
	h.button
		.attrs({
			type: 'button',
			'aria-busy': String(isSelectionPending(input.delivery, input.selection)),
			'aria-label': input.ariaLabel,
		})
		.disabled(input.delivery.pending)
		.on('click', PullRequestChecksBlockMessage.ClickedSendChecks({ selection: input.selection }))
		.class(
			'whitespace-nowrap font-mono text-[10px] text-[var(--terminal-accent)] hover:underline disabled:cursor-default disabled:no-underline disabled:opacity-60',
		)
		.children(isSelectionPending(input.delivery, input.selection) ? 'Sending…' : input.label)

const CheckRow = (h: H, input: { check: CheckRowType; group: CheckGroupKind; delivery: CheckDelivery | null }) => {
	const { check, group, delivery } = input
	const duration = formatCheckDuration(check)
	const isFailing = group === 'failed'
	const hasActionLine = isFailing && (check.detailsUrl !== null || delivery !== null)
	return h.div.class(cn('flex flex-col', isFailing && 'border-b border-border/40')).children(
		h.div.class('flex min-h-5 min-w-0 items-center gap-1.5 py-0.5 pl-5 pr-2').children(
			CheckStateIcon(h, group),
			Tooltip(h, {
				key: `${group}:${check.id}`,
				props: { side: 'bottom' },
				view: (tooltip) =>
					TooltipSpanTrigger(tooltip, h.span.class('min-w-0 flex-1 truncate text-[11px]')).children(
						check.name,
						TooltipContent(h, tooltip, { class: 'max-w-md break-words text-xs', children: [check.name] }),
					),
			}),
			duration ? h.span.class('shrink-0 font-mono text-[10px] text-muted-foreground').children(duration) : null,
		),
		hasActionLine
			? h.div.class('flex items-center gap-3 border-t border-border/40 py-1 pl-5 pr-2').children(
					check.detailsUrl
						? h.a
								.attrs({
									href: check.detailsUrl,
									target: '_blank',
									rel: 'noreferrer',
									'aria-label': `Open ${check.name} on GitHub`,
								})
								.class(
									'inline-flex items-center gap-1 whitespace-nowrap font-mono text-[10px] text-muted-foreground hover:text-[var(--terminal-accent)]',
								)
								.children('GitHub', Icon(h, 'ExternalLink', ExternalLink, { class: 'h-2.5 w-2.5' }))
						: null,
					delivery
						? [
								h.span.class('flex-1'),
								SendChecksButton(h, {
									delivery,
									selection: [check.name],
									label: SEND_LABELS[delivery.kind].one,
									ariaLabel: `${SEND_LABELS[delivery.kind].one}: ${check.name}`,
								}),
							]
						: null,
				)
			: null,
	)
}

const CheckGroupSection = (
	h: H,
	input: { group: CheckGroupKind; checks: readonly CheckRowType[]; delivery: CheckDelivery | null; isOpen: boolean },
) => {
	const { group, checks, delivery, isOpen } = input
	if (checks.length === 0) {
		return null
	}
	const names = checks.map((check) => check.name).join(', ')
	return h.div.attr('data-testid', `check-group-${group}`).children(
		h.button
			.attrs({ type: 'button', 'aria-expanded': String(isOpen) })
			.on('click', PullRequestChecksBlockMessage.ToggledGroup({ group }))
			.class('flex w-full min-w-0 items-center gap-1.5 border-b border-border/40 px-2 py-1 text-left')
			.children(
				h.span
					.attr('aria-hidden', 'true')
					.class('w-2 shrink-0 font-mono text-[9px] text-muted-foreground')
					.children(isOpen ? '▾' : '▸'),
				h.span
					.class(cn('shrink-0 font-mono text-[10px]', GROUP_TEXT[group]))
					.children(`${checks.length} ${GROUP_LABELS[group]}`),
				h.span.class('min-w-0 flex-1 truncate text-[10px] text-muted-foreground').children(names),
			),
		isOpen
			? h.div.children(checks.map((check) => CheckRow(h, { check, group, delivery }).key(`${group}:${check.id}`)))
			: null,
	)
}

export const PullRequestChecksBlock = Html.component({
	name: 'PullRequestChecksBlock',
	props: PullRequestChecksBlockProps,
	model: PullRequestChecksBlockModel,
	message: PullRequestChecksBlockMessage,
	events: PullRequestChecksBlockEvents,
}).make({
	init: () => ({ open: { failed: true, running: false, passed: false } }),
	update: {
		ToggledGroup: ($, { group }) => $.evolve({ open: (open) => ({ ...open, [group]: !open[group] }) }),
		ClickedSendChecks: ($, { selection }) =>
			$.emit(PullRequestChecksBlockEvents.RequestedSendChecks({ selection })),
	},
	view: (h, model) => {
		const { checks } = h.props
		const delivery = h.props.delivery ?? null
		if (checks.length === 0) {
			return h.text('')
		}
		const groups = groupChecks(checks)
		const kind = rollupKindOf(groups)
		const headline = groups[kind].length
		const sendAll = delivery !== null && groups.failed.length > 0 ? delivery : null

		return h.div.attr('data-testid', 'pull-request-checks-block').children(
			h.div.class(cn('border-l-2 px-2.5 py-2', ROLLUP_SURFACE[kind])).children(
				h.div
					.class('flex min-w-0 items-baseline gap-2')
					.children(
						h.span
							.class(cn('shrink-0 font-mono text-xl leading-none font-semibold', GROUP_TEXT[kind]))
							.children(`${headline} / ${groups.total}`),
						h.span.class('min-w-0 truncate text-[11px]').children(ROLLUP_LABELS[kind]),
					),
				h.div
					.class('mt-1 font-mono text-[10px] text-muted-foreground')
					.children(
						`${groups.passed.length} passed · ${groups.running.length} running · ${groups.failed.length} failed`,
					),
				h.div
					.attr('aria-hidden', 'true')
					.class('mt-2 flex h-[3px] gap-px')
					.children(
						GROUP_ORDER.flatMap((group) =>
							groups[group].map((check) =>
								h.i.key(`${group}:${check.id}`).class(cn('flex-1', GROUP_BAR[group])),
							),
						),
					),
				sendAll
					? h.div.class('mt-1.5 flex justify-end').children(
							SendChecksButton(h, {
								delivery: sendAll,
								selection: null,
								label: SEND_LABELS[sendAll.kind].all,
								ariaLabel: SEND_LABELS[sendAll.kind].all,
							}),
						)
					: null,
				delivery?.error
					? h.p.attr('role', 'alert').class('mt-1 text-[10px] text-destructive').children(delivery.error)
					: null,
			),
			GROUP_ORDER.map((group) =>
				CheckGroupSection(h, { group, checks: groups[group], delivery, isOpen: model.open[group] }),
			),
		)
	},
})
