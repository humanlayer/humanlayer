import { Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Ellipsis, LoaderCircle, Send } from 'lucide'

import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'

export const TRAY_OVERFLOW_KEYS = [
	'attachments',
	'permission',
	'auto-advance',
	'host',
	'directory',
	'workflow',
	'worktree',
]

export interface LauncherV3SubmitProps {
	disabled?: boolean
	submitting?: boolean
	waiting?: boolean
	/** Platform-aware label for the active Send-message binding. */
	submitShortcutLabel?: string
}

export interface LauncherV3StatusProps {
	message: string | null
	waiting?: boolean
}

type SectionName =
	| 'identity'
	| 'prompt'
	| 'uploads'
	| 'agent'
	| 'tray'
	| 'host-state'
	| 'host-pressure'
	| 'status'
	| 'progress'
	| 'chips'
	| 'drafts'
	| 'workflow-graph'
	| 'workspace'

// A section the caller leaves out (`undefined`) draws nothing, as a missing keyed child did.
// `R` is what the sections' children require, so a component that draws the page keeps them (an `any` here makes it unmountable).
type Sections<Msg, R> = {
	readonly [K in SectionName]?: View.Content<Msg, R> | string | false | null | undefined
}

/**
 * Provider-free Launcher V3 page layout. Callers fill its sections with drawn leaves:
 * `LauncherV3View(h, { identity, prompt, uploads, agent, tray, 'host-state': ..., ... })`.
 *
 * The composer and its expanded content are one contiguous surface. A fixed
 * responsive top spacer preserves the initial composer position while the
 * flexible bottom spacer collapses as expanded content grows downward.
 */
export const LauncherV3View = <Msg, R = never>(h: Html.H<Msg>, sections: Sections<Msg, R>) =>
	h.main
		.class('scrollbar-hide h-full w-full min-h-0 overflow-y-auto overscroll-y-contain')
		.children(
			h.div
				.class('flex min-h-full w-full flex-col px-4 pb-16 sm:px-6')
				.children(
					h.div.attr('aria-hidden', 'true').class('h-[clamp(2rem,8vh,6rem)] shrink-0'),
					h.div
						.class('mx-auto w-full min-w-0 max-w-[1400px]')
						.children(
							h.div
								.class('@container/layout flex min-w-0 flex-col items-center')
								.children(
									h.div
										.class('flex w-full min-w-0 max-w-4xl flex-col')
										.children(
											h.h1
												.class('mb-6 text-center text-3xl font-medium tracking-tight')
												.children('What should we build today?'),
											h.div.class('mb-4 min-h-6').children(sections.identity),
											h.div
												.class(
													'@container/frame min-w-0 border-l-2 border-l-[var(--terminal-accent)] bg-foreground/10',
												)
												.children(
													sections.prompt,
													(sections.uploads !== undefined || sections.agent !== undefined) &&
														h.div
															.attr('aria-label', 'Attached context and model')
															.class(
																'flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2',
															)
															.children(
																sections.uploads,
																h.div
																	.class('ml-auto shrink-0')
																	.children(sections.agent),
															),
													sections.tray,
												),
											sections['host-state'],
											sections['host-pressure'],
											sections.status,
											sections.progress,
											sections.chips !== undefined &&
												h.div.class('mt-2').children(sections.chips),
											h.div
												.class('group/drafts contents')
												.children(
													sections.drafts,
													h.div
														.class(
															'contents group-has-[[data-launcher-recent-drafts]]/drafts:hidden',
														)
														.children(sections['workflow-graph'], sections.workspace),
												),
										),
								),
						),
					h.div.attr('aria-hidden', 'true').class('flex-1'),
				),
		)

const TrayDensity = Schema.Literals(['wide', 'compact', 'minimal'])

const TrayLayout = Schema.Struct({ density: TrayDensity, hidden: Schema.Array(Schema.String) })
type TrayLayout = typeof TrayLayout.Type

const INITIAL_LAYOUT: TrayLayout = { density: 'wide', hidden: [] }

export const LauncherTrayViewProps = Schema.Struct({
	// The keys of the tray's items in draw order, `submit` apart: the keys of the children the React tray was given.
	keys: Schema.Array(Schema.String),
})

export const LauncherTrayViewMessage = UiSchema.TaggedEnum({
	MeasuredTray: { density: TrayDensity, hidden: Schema.Array(Schema.String) },
})

// What the React tray's mount effect did: fit the items into the width, first by shrinking their labels, then by moving items into the overflow popup, on every resize and every change inside the tray.
export const MeasureTray = Mount.makeStream('app/launcher/MeasureTray', {}, (root: HTMLElement) =>
	Stream.callback<TrayLayout>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				let frame: number | null = null
				let last = INITIAL_LAYOUT

				const measure = () => {
					frame = null
					const items = Array.from(root.querySelectorAll<HTMLElement>(':scope > [data-launcher-tray-item]'))
					const itemsByKey = new Map(items.map((item) => [item.dataset.launcherTrayItem, item]))
					const more = root.querySelector<HTMLElement>(':scope > [data-launcher-tray-more-wrapper]')
					const submit = root.querySelector<HTMLElement>(':scope > [data-launcher-tray-submit]')
					if (!more || !submit) {
						return
					}

					for (const item of items) {
						item.style.display = 'flex'
					}
					more.style.display = 'none'

					const styles = getComputedStyle(root)
					const available =
						root.clientWidth -
						Number.parseFloat(styles.paddingLeft) -
						Number.parseFloat(styles.paddingRight)
					if (available <= 0) {
						return
					}
					const gap = Number.parseFloat(styles.columnGap) || 0
					const widthOf = (element: HTMLElement) => element.getBoundingClientRect().width
					const fits = () => {
						const visible = items.filter((item) => item.style.display !== 'none')
						const controls = [...visible]
						if (more.style.display !== 'none') {
							controls.push(more)
						}
						controls.push(submit)
						return (
							controls.reduce((total, element) => total + widthOf(element), 0) +
								gap * (controls.length - 1) <=
							available
						)
					}

					const candidates = ['wide', 'compact', 'minimal'] as const
					let density: 'wide' | 'compact' | 'minimal' = 'wide'
					for (const candidate of candidates) {
						root.dataset.density = candidate
						density = candidate
						if (fits()) {
							break
						}
					}

					const hidden: string[] = []
					if (!fits()) {
						more.style.display = 'flex'
						for (const key of TRAY_OVERFLOW_KEYS) {
							if (fits()) {
								break
							}
							const item = itemsByKey.get(key)
							if (!item) {
								continue
							}
							item.style.display = 'none'
							hidden.push(key)
						}
					}

					for (const item of items) {
						item.style.removeProperty('display')
					}
					more.style.removeProperty('display')
					if (last.density !== density || last.hidden.join(':') !== hidden.join(':')) {
						last = { density, hidden }
						Queue.offerUnsafe(queue, last)
					}
				}

				const scheduleMeasure = () => {
					if (frame !== null) {
						cancelAnimationFrame(frame)
					}
					frame = requestAnimationFrame(measure)
				}
				const resizeObserver =
					typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleMeasure)
				const mutationObserver = new MutationObserver(scheduleMeasure)
				resizeObserver?.observe(root)
				mutationObserver.observe(root, { childList: true, subtree: true, characterData: true })
				scheduleMeasure()

				return () => {
					resizeObserver?.disconnect()
					mutationObserver.disconnect()
					if (frame !== null) {
						cancelAnimationFrame(frame)
					}
				}
			}),
			(stop) => Effect.sync(stop),
		),
	),
)

// A tray item and its copy in the overflow popup are two slots, because a slot is placed once: write each with its own `key` (`permission` and `overflow-permission`), as React drew the control twice.
export const LauncherTrayView = Html.component({
	name: 'LauncherTrayView',
	props: LauncherTrayViewProps,
	model: TrayLayout,
	message: LauncherTrayViewMessage,
	slots: [
		'attachments',
		'permission',
		'auto-advance',
		'host',
		'directory',
		'workflow',
		'worktree',
		'submit',
		'overflow-attachments',
		'overflow-permission',
		'overflow-auto-advance',
		'overflow-host',
		'overflow-directory',
		'overflow-workflow',
		'overflow-worktree',
	],
}).make({
	init: () => INITIAL_LAYOUT,
	update: {
		MeasuredTray: ($, { density, hidden }) =>
			$.model.density === density && $.model.hidden.join(':') === hidden.join(':')
				? $.model
				: $.evolve({ density, hidden }),
	},
	view: (h, model) => {
		const itemSlots = new Map<string, View.Outlet>([
			['attachments', h.slots.attachments],
			['permission', h.slots.permission],
			['auto-advance', h.slots['auto-advance']],
			['host', h.slots.host],
			['directory', h.slots.directory],
			['workflow', h.slots.workflow],
			['worktree', h.slots.worktree],
		])
		const overflowSlots = new Map<string, View.Outlet>([
			['attachments', h.slots['overflow-attachments']],
			['permission', h.slots['overflow-permission']],
			['auto-advance', h.slots['overflow-auto-advance']],
			['host', h.slots['overflow-host']],
			['directory', h.slots['overflow-directory']],
			['workflow', h.slots['overflow-workflow']],
			['worktree', h.slots['overflow-worktree']],
		])
		const itemKeys = h.props.keys.filter((key) => key !== 'submit')
		const itemClass = (key: string) =>
			cn(
				key === 'directory'
					? 'max-w-80 shrink-0'
					: key === 'host'
						? 'min-w-[50px] shrink group-data-[density=wide]/tray:min-w-[160px]'
						: 'shrink-0',
				model.hidden.includes(key) && 'hidden',
			)

		return h.div
			.attrs({ 'aria-label': 'Launch controls', 'data-density': model.density })
			.class(
				'group/tray @container/tray flex w-full min-w-0 flex-nowrap items-center gap-1 overflow-hidden bg-foreground/5 p-2 text-foreground',
			)
			.onMount(
				MeasureTray().pipe(
					Mount.map(({ density, hidden }) => LauncherTrayViewMessage.MeasuredTray({ density, hidden })),
				),
			)
			.children(
				itemKeys.map((key) =>
					h.div
						.key(key)
						.attrs({ 'data-launcher-tray-item': key, 'data-launcher-tray-measure': 'true' })
						.class(itemClass(key))
						.children(itemSlots.get(key)),
				),
				Popover(h, {
					props: { align: 'end', sideOffset: 4, preventClose: ['focus-out'] },
					onEmit: { ChangedOpen: () => undefined },
					view: (popover) =>
						h.div
							.attrs({ 'data-launcher-tray-more-wrapper': 'true', 'data-launcher-tray-measure': 'true' })
							.class(cn('shrink-0', model.hidden.length === 0 && 'hidden'))
							.children(
								PopoverContent(h, popover, {
									class: 'w-auto min-w-64 p-2',
									children: popover.open
										? [
												h.p
													.class(
														'px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground',
													)
													.children('Launch controls'),
												h.div
													.attr('data-density', 'wide')
													.class('group/tray flex flex-col items-stretch gap-1')
													.children(
														model.hidden.map((key) =>
															h.div
																.key(key)
																.class('flex min-w-0 items-center')
																.children(overflowSlots.get(key)),
														),
													),
											]
										: [],
								}),
								PopoverTrigger(
									popover,
									Button(h, {
										type: 'button',
										variant: 'ghost',
										size: 'icon',
										class: 'size-7',
									}).attrs({
										'aria-label': `More launch controls (${model.hidden.length})`,
										title: `${model.hidden.length} more launch controls`,
									}),
								).children(Icon(h, 'Ellipsis', Ellipsis, { class: 'size-3.5' })),
							),
				}),
				h.div
					.attrs({ 'data-launcher-tray-submit': 'true', 'data-launcher-tray-measure': 'true' })
					.class('ml-auto shrink-0')
					.children(h.slots.submit),
			)
	},
})

export const LauncherWorkflowSummary = <Msg>(h: Html.H<Msg>) =>
	h.span
		.class('whitespace-nowrap px-2 font-mono text-xs font-medium uppercase tracking-wider text-foreground')
		.children('Freeform')

const submitTitle = (input: { readonly waiting: boolean; readonly submitting: boolean; readonly label: string }) => {
	if (input.waiting) {
		return 'Waiting for a task title'
	}
	return input.submitting ? 'Creating task' : `Create task (${input.label})`
}

const submitLabel = (input: { readonly waiting: boolean; readonly submitting: boolean }) => {
	if (input.waiting) {
		return 'Waiting...'
	}
	return input.submitting ? 'Creating...' : 'Create task'
}

/** Pure submit/readiness display. The owning form supplies native submit behavior. */
export const LauncherV3Submit = <Msg>(h: Html.H<Msg>, input: LauncherV3SubmitProps = {}) => {
	const disabled = input.disabled ?? false
	const submitting = input.submitting ?? false
	const waiting = input.waiting ?? false
	const label = input.submitShortcutLabel ?? formatShortcut(hotkeysCatalog.textEditing.shortcuts.submit.display)
	const busy = submitting || waiting
	return Button(h, { type: 'submit', variant: 'default', class: 'ml-auto h-7 px-2 text-xs' })
		.attrs({ 'aria-label': 'Create task', title: submitTitle({ waiting, submitting, label }) })
		.disabled(disabled || busy)
		.children(
			busy
				? Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3.5 animate-spin' })
				: Icon(h, 'Send', Send, { class: 'size-3.5' }),
			h.span
				.class('group-data-[density=compact]/tray:hidden group-data-[density=minimal]/tray:hidden')
				.children(submitLabel({ waiting, submitting })),
			!busy &&
				KeyboardShortcut(h, { size: 'xs', class: 'group-data-[density=minimal]/tray:hidden' }).children(label),
		)
}

/** Readiness feedback sits below the composer so it never changes the tray layout. */
export const LauncherV3Status = <Msg>(h: Html.H<Msg>, input: LauncherV3StatusProps) => {
	if (!input.message) {
		return undefined
	}
	const waiting = input.waiting ?? false
	return h.div
		.class(
			'mt-2 flex min-h-5 items-center justify-end gap-2 px-1 text-right font-mono text-xs text-muted-foreground',
		)
		.children(
			waiting &&
				Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3 animate-spin text-[var(--terminal-success)]' }),
			h.p.attr('role', waiting ? 'status' : 'alert').children(input.message),
		)
}
