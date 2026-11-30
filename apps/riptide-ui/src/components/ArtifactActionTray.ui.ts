import { Mount, UiSchema, type View } from '@effect/ui'
import { MenuItem } from '@effect/ui-kit/Menu'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	DropdownMenu,
	DropdownMenuContent,
	type DropdownMenuParts,
	DropdownMenuTrigger,
} from '@humanlayer/ui/components/dropdown-menu.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Ellipsis } from 'lucide'

import type { ArtifactActionKey } from './ArtifactActionTray.types'

const TrayMeasurement = Schema.Struct({
	hiddenKeys: Schema.Array(Schema.String),
	optionalLeadingHidden: Schema.Boolean,
})
type TrayMeasurement = typeof TrayMeasurement.Type

// Shows every control, then hides them in `overflowOrder` until the row fits, as the React tray's effect did.
// Returns null when the row has no room to measure.
const measureTray = (root: HTMLElement, overflowOrder: readonly string[]): TrayMeasurement | null => {
	const items = Array.from(root.querySelectorAll<HTMLElement>('[data-artifact-tray-item]'))
	const itemsByKey = new Map(items.map((item) => [item.dataset.artifactTrayItem, item]))
	const more = root.querySelector<HTMLElement>('[data-artifact-tray-more]')
	const fixed = root.querySelector<HTMLElement>('[data-artifact-tray-fixed]')
	const optional = root.querySelector<HTMLElement>('[data-artifact-tray-optional-leading]')
	if (!more || !fixed) {
		return null
	}

	for (const item of items) {
		item.style.display = 'flex'
	}
	if (optional) {
		optional.style.display = 'flex'
	}
	more.style.display = 'none'

	const styles = getComputedStyle(root)
	const paddingLeft = Number.parseFloat(styles.paddingLeft) || 0
	const paddingRight = Number.parseFloat(styles.paddingRight) || 0
	const available = root.clientWidth - paddingLeft - paddingRight
	if (available <= 0) {
		return null
	}
	const gap = Number.parseFloat(styles.columnGap) || 0
	const widthOf = (element: HTMLElement) => element.getBoundingClientRect().width
	const fits = () => {
		const visibleItems = items.filter((item) => item.style.display !== 'none')
		const controls = [...visibleItems]
		if (optional && optional.style.display !== 'none') {
			controls.unshift(optional)
		}
		if (more.style.display !== 'none') {
			controls.push(more)
		}
		controls.push(fixed)
		return (
			controls.reduce((total, element) => total + widthOf(element), 0) + gap * Math.max(controls.length - 1, 0) <=
			available
		)
	}

	const hiddenKeys: string[] = []
	if (!fits()) {
		more.style.display = 'flex'
		for (const key of overflowOrder) {
			if (fits()) {
				break
			}
			const item = itemsByKey.get(key)
			if (!item) {
				continue
			}
			item.style.display = 'none'
			hiddenKeys.push(key)
		}
		if (!fits() && optional) {
			optional.style.display = 'none'
		}
	}

	const optionalLeadingHidden = optional?.style.display === 'none'
	for (const item of items) {
		item.style.removeProperty('display')
	}
	optional?.style.removeProperty('display')
	more.style.removeProperty('display')
	return { hiddenKeys, optionalLeadingHidden }
}

// Measures on mount, on resize of the row and on any change of its content, one animation frame after the change.
// `overflowOrder` is read once, as the React effect read it on mount.
const MeasureTray = Mount.makeStream(
	'app/artifact-action-tray/MeasureTray',
	{ args: { overflowOrder: Schema.Array(Schema.String) } },
	(root: HTMLElement, { overflowOrder }) =>
		Stream.callback<TrayMeasurement>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					let frame: number | null = null
					const measure = () => {
						frame = null
						const measurement = measureTray(root, overflowOrder)
						if (measurement !== null) {
							Queue.offerUnsafe(queue, measurement)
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

const ArtifactActionTrayMessage = UiSchema.TaggedEnum({
	MeasuredTray: { hiddenKeys: Schema.Array(Schema.String), optionalLeadingHidden: Schema.Boolean },
	PickedOverflowItem: { value: Schema.String },
})

export const ArtifactActionTrayEvents = UiSchema.TaggedEnum({ Picked: { value: Schema.String } })

export const ArtifactActionTrayProps = Schema.Struct({
	// Each action's overflow menu entries, which the kit's menu needs listed up front, in draw order.
	actions: Schema.Array(
		Schema.Struct({
			key: Schema.String,
			placement: Schema.Literals(['leading', 'trailing']),
			items: Schema.Array(MenuItem),
		}),
	),
	overflowOrder: Schema.Array(Schema.String),
	size: Schema.Literals(['sm', 'default']),
})

const sameKeys = (left: readonly string[], right: readonly string[]) =>
	left.length === right.length && left.every((key, index) => key === right[index])

// The headless owner: which actions the row has no room for, and the overflow menu for them. Drawn by `ArtifactActionTray`.
export const ArtifactActionTrayOwner = Html.component({
	name: 'UiArtifactActionTray',
	props: ArtifactActionTrayProps,
	model: Schema.Struct({
		hiddenKeys: Schema.Array(Schema.String),
		optionalLeadingHidden: Schema.Boolean,
	}),
	message: ArtifactActionTrayMessage,
	events: ArtifactActionTrayEvents,
}).make({
	init: () => ({ hiddenKeys: [], optionalLeadingHidden: false }),
	update: {
		MeasuredTray: ($, { hiddenKeys, optionalLeadingHidden }) =>
			sameKeys($.model.hiddenKeys, hiddenKeys) && $.model.optionalLeadingHidden === optionalLeadingHidden
				? $.model
				: $.evolve({ hiddenKeys, optionalLeadingHidden }),
		PickedOverflowItem: ($, { value }) => $.emit(ArtifactActionTrayEvents.Picked({ value })),
	},
	parts: (p, model) =>
		p.child(DropdownMenu, {
			props: {
				items: p.props.actions
					.filter((action) => model.hiddenKeys.includes(action.key))
					.flatMap((action) => action.items),
				align: 'end',
			},
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => ArtifactActionTrayMessage.PickedOverflowItem({ value }),
			},
			parts: (menu) => ({
				menu,
				hiddenKeys: model.hiddenKeys,
				optionalLeadingHidden: model.optionalLeadingHidden,
				root: p.part('div', (root) =>
					root.onMount(
						MeasureTray({ overflowOrder: p.props.overflowOrder }).pipe(
							Mount.map((measurement) => ArtifactActionTrayMessage.MeasuredTray(measurement)),
						),
					),
				),
			}),
		}),
})

export interface ArtifactActionTrayAction<Msg> {
	readonly key: ArtifactActionKey
	readonly placement: 'leading' | 'trailing'
	// The overflow menu's entries for this action (value, label, disabled, checked), matching the items `overflow` draws.
	readonly items: ReadonlyArray<typeof MenuItem.Type>
	readonly inline: View.Input<Msg>
	// The action's menu entries, drawn when the row has no room for the inline control: `DropdownMenuItem(h, menu, { value, ... })`.
	readonly overflow: (menu: DropdownMenuParts) => View.Children<Msg, never>
}

// The row of artifact actions that moves the ones that do not fit into a "more" menu, in `overflowOrder`.
// `ArtifactActionTray(h, { actions, overflowOrder, optionalLeading, fixedAction, size, onOverflowPicked: (value) => msg })`.
// An overflow entry's `value` must be unique across the actions; the pick arrives once, as `onOverflowPicked(value)`.
// `key` is needed when two trays are drawn in one view.
export const ArtifactActionTray = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly actions: ReadonlyArray<ArtifactActionTrayAction<Msg>>
		readonly overflowOrder: readonly ArtifactActionKey[]
		readonly optionalLeading?: View.Input<Msg> | undefined
		readonly fixedAction: View.Input<Msg>
		readonly size: 'sm' | 'default'
		readonly onOverflowPicked: (value: string) => NoInfer<Msg> | undefined
	},
) =>
	ArtifactActionTrayOwner(h, {
		key: input.key,
		props: {
			actions: input.actions.map(({ key, placement, items }) => ({ key, placement, items })),
			overflowOrder: input.overflowOrder,
			size: input.size,
		},
		onEmit: { Picked: ({ value }) => input.onOverflowPicked(value) },
		view: (tray) => {
			const hiddenKeySet = new Set(tray.hiddenKeys)
			const leadingActions = input.actions.filter((action) => action.placement === 'leading')
			const trailingActions = input.actions.filter((action) => action.placement === 'trailing')
			const hiddenActions = input.actions.filter((action) => hiddenKeySet.has(action.key))

			const renderAction = (action: ArtifactActionTrayAction<Msg>) =>
				h.div
					.key(action.key)
					.attr('data-artifact-tray-item', action.key)
					.class(
						cn(
							'shrink-0',
							// Preserve the header height through the wrapper for underline tabs and dividers.
							action.placement === 'leading' && 'flex items-center self-stretch',
							hiddenKeySet.has(action.key) && 'hidden',
						),
					)
					.children(action.inline)

			return tray
				.root(h.div)
				.attr('aria-label', 'Artifact action tray')
				.class('flex min-w-0 flex-1 flex-nowrap items-center gap-2 self-stretch overflow-hidden')
				.children(
					input.optionalLeading
						? h.div
								.attr('data-artifact-tray-optional-leading', '')
								.class(cn('min-w-0 shrink-0', tray.optionalLeadingHidden && 'hidden'))
								.children(input.optionalLeading)
						: null,
					leadingActions.map(renderAction),
					h.div.class('ml-auto flex min-w-0 shrink-0 items-center gap-2').children(
						trailingActions.map(renderAction),
						h.div
							.attr('data-artifact-tray-more', '')
							.class(cn('shrink-0', hiddenActions.length === 0 && 'hidden'))
							.children(
								DropdownMenuContent(h, tray.menu, {
									class: 'min-w-56',
									children: hiddenActions.flatMap((action) => action.overflow(tray.menu)),
								}),
								DropdownMenuTrigger(
									tray.menu,
									Button(h, {
										variant: 'ghost',
										size: 'icon',
										class: input.size === 'sm' ? 'size-6' : 'size-8',
									})
										.attr('aria-label', `More artifact actions (${hiddenActions.length})`)
										.attr('title', `${hiddenActions.length} more artifact actions`),
								).children(
									Icon(h, 'Ellipsis', Ellipsis, {
										class: input.size === 'sm' ? 'size-3.5' : 'size-4',
									}),
								),
							),
						h.div.attr('data-artifact-tray-fixed', '').class('shrink-0').children(input.fixedAction),
					),
				)
		},
	})
