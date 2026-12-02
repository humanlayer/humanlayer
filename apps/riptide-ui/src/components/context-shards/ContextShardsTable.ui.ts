import type { View } from '@effect/ui'
import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { UserContextShardRow } from '@humanlayer/riptide-api-contract/api/context-shards/list'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { TooltipContent, Tooltip, TooltipTimeTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { formatCompactRelativeTime, formatLocalAbsoluteTime } from '@humanlayer/ui/lib/time-format'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema, Stream } from 'effect'
import { ChevronRight, RotateCcw, Search, Trash2 } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

export type ShardSort = 'newest' | 'oldest'
export type ShardStatusFilter = 'all' | UserContextShardRow['state']

export const sortLabels: Record<ShardSort, string> = {
	newest: 'Newest first',
	oldest: 'Oldest first',
}

export const statusFilterLabels: Record<ShardStatusFilter, string> = {
	all: 'All statuses',
	enabled: 'Enabled',
	disabled: 'Disabled',
	dismissed: 'Dismissed',
}

export function sortShards(rows: UserContextShardRow[], sort: ShardSort) {
	return [...rows].sort((left, right) => {
		switch (sort) {
			case 'oldest':
				return left.createdAt - right.createdAt
			case 'newest':
			default:
				return right.createdAt - left.createdAt
		}
	})
}

export const ContextShardsTableProps = Schema.Struct({
	rows: opaque<UserContextShardRow[]>(),
	pendingShardId: Schema.optional(Schema.NullOr(Schema.String)),
})

export const ContextShardsTableEvents = UiSchema.TaggedEnum({
	RequestedAlwaysOn: { shardId: Schema.String, enabled: Schema.Boolean },
	RequestedDismiss: { shardId: Schema.String },
	RequestedRestore: { shardId: Schema.String },
})

const ContextShardsTableMessage = UiSchema.TaggedEnum({
	ClickedAlwaysOn: { shardId: Schema.String, enabled: Schema.Boolean },
	ClickedRestore: { shardId: Schema.String },
	ClickedDismissShard: { shardId: Schema.String },
	UpdatedSearchQuery: { value: Schema.String },
	PickedStatusFilter: { value: Schema.String },
	PickedSort: { value: Schema.String },
	ClickedCancelDismiss: {},
	ClickedConfirmDismiss: {},
	RequestedCloseDismissDialog: {},
	PressedCancelShortcut: {},
	PressedConfirmShortcut: {},
})

type Msg = typeof ContextShardsTableMessage.Type
// A nested headless child's `R` is `any` until it is annotated.
type Content = View.Content<Msg, never>

const isSort = (value: string): value is ShardSort => Object.hasOwn(sortLabels, value)
const isStatusFilter = (value: string): value is ShardStatusFilter => Object.hasOwn(statusFilterLabels, value)

// Read when the view runs: the React file imports this one, so its constants do not exist yet while this module loads.
const itemsOf = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))

const DISMISS_HOTKEY_OPTIONS = {
	enableOnFormTags: true,
	preventDefault: true,
	stopPropagation: true,
	scopes: [HOTKEY_SCOPES.CONTEXT_SHARD_DISMISS_DIALOG],
} as const

const shardRow = (h: Html.H<Msg>, row: UserContextShardRow, pendingShardId: string | null | undefined): Content => {
	const isEnabled = row.state === 'enabled'
	const isDismissed = row.state === 'dismissed'
	const isPending = pendingShardId === row.id

	return h.div
		.key(row.id)
		.attr('data-shard-id', row.id)
		.class(
			cn(
				'group relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 p-4 transition-colors duration-200 hover:bg-muted/10 sm:grid-cols-[minmax(0,1fr)_5rem_8rem]',
				isEnabled &&
					'before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-[var(--terminal-success)] bg-[var(--terminal-success)]/[0.035] hover:bg-[var(--terminal-success)]/[0.06]',
				isDismissed && 'opacity-60',
			),
		)
		.children(
			h.div
				.class('min-w-0')
				.children(h.p.class('min-w-0 break-words text-sm leading-6 text-foreground').children(row.shardText)),
			Tooltip(h, {
				key: row.id,
				props: {},
				view: (tooltip) =>
					TooltipTimeTrigger(
						tooltip,
						h.time
							.attr('datetime', new Date(row.createdAt).toISOString())
							.class(
								'col-start-1 row-start-2 cursor-help text-xs text-muted-foreground sm:col-start-2 sm:row-start-1 sm:pt-1.5',
							),
					).children(
						formatCompactRelativeTime(row.createdAt),
						TooltipContent(h, tooltip, { children: [formatLocalAbsoluteTime(row.createdAt)] }),
					),
			}),
			h.div
				.class(
					'col-start-2 row-span-2 row-start-1 flex items-start justify-end gap-2 sm:col-start-3 sm:row-span-1',
				)
				.children(
					isDismissed
						? Button(h, { type: 'button', size: 'sm', variant: 'outline' })
								.disabled(isPending)
								.on('click', () => ContextShardsTableMessage.ClickedRestore({ shardId: row.id }))
								.children(Icon(h, 'RotateCcw', RotateCcw, { class: 'size-3.5' }), 'Restore')
						: [
								Button(h, {
									type: 'button',
									size: 'sm',
									variant: 'outline',
									class: cn(
										isEnabled
											? 'border-destructive/50 text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive'
											: 'border-[var(--terminal-success)]/50 text-[var(--terminal-success)] hover:border-[var(--terminal-success)] hover:bg-[var(--terminal-success)]/10 hover:text-[var(--terminal-success)]',
									),
								})
									.disabled(isPending)
									.on('click', () =>
										ContextShardsTableMessage.ClickedAlwaysOn({
											shardId: row.id,
											enabled: !isEnabled,
										}),
									)
									.children(isEnabled ? 'Disable' : 'Enable'),
								Button(h, {
									type: 'button',
									size: 'icon',
									variant: 'ghost',
									class: 'size-8 text-destructive hover:border-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:border-destructive focus-visible:ring-destructive/50',
								})
									.disabled(isPending)
									.attr('aria-label', 'Dismiss shard')
									.on('click', () =>
										ContextShardsTableMessage.ClickedDismissShard({ shardId: row.id }),
									)
									.children(Icon(h, 'Trash2', Trash2, { class: 'size-4' })),
							],
				),
		)
}

const shardGroup = (
	h: Html.H<Msg>,
	rows: UserContextShardRow[],
	pendingShardId: string | null | undefined,
): Content | undefined =>
	rows.length === 0 ? undefined : h.div.children(rows.map((row) => shardRow(h, row, pendingShardId)))

const dismissedShardGroup = (
	h: Html.H<Msg>,
	rows: UserContextShardRow[],
	pendingShardId: string | null | undefined,
): Content | undefined => {
	if (rows.length === 0) {
		return undefined
	}
	return Collapsible(h, {
		key: 'dismissed',
		props: { defaultOpen: false },
		onEmit: { Toggled: () => undefined },
		view: (collapsible) =>
			CollapsibleRoot(collapsible, h.div).children(
				CollapsibleTrigger(
					collapsible,
					h.button.class(
						'group flex items-center gap-1 px-4 py-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring',
					),
				)
					// Radix leaves a closed collapsible's trigger without a `type`; the kit part sets none either.
					.children(
						Icon(h, 'ChevronRight', ChevronRight, {
							class: cn(
								'size-3 transition-transform',
								// `group-data-[state=open]:rotate-90` keys on the trigger's own state attribute.
								'group-data-[state=open]:rotate-90',
							),
						}),
						'Dismissed',
						h.span.class('ml-1 text-[10px] font-normal').children(String(rows.length)),
					),
				CollapsibleContent(collapsible, h.div)?.children(
					collapsible.open ? shardGroup(h, rows, pendingShardId) : undefined,
				),
			),
	})
}

export const ContextShardsTable = Html.component({
	name: 'ContextShardsTable',
	props: ContextShardsTableProps,
	model: Schema.Struct({
		shardToDismiss: Schema.NullOr(Schema.String),
		searchQuery: Schema.String,
		sort: Schema.Literals(['newest', 'oldest']),
		statusFilter: Schema.Literals(['all', 'enabled', 'disabled', 'dismissed']),
	}),
	message: ContextShardsTableMessage,
	events: ContextShardsTableEvents,
}).make({
	init: () => ({ shardToDismiss: null, searchQuery: '', sort: 'newest', statusFilter: 'all' }),
	update: {
		ClickedAlwaysOn: ($, { shardId, enabled }) =>
			$.emit(ContextShardsTableEvents.RequestedAlwaysOn({ shardId, enabled })),
		ClickedRestore: ($, { shardId }) => $.emit(ContextShardsTableEvents.RequestedRestore({ shardId })),
		ClickedDismissShard: ($, { shardId }) => $.evolve({ shardToDismiss: shardId }),
		UpdatedSearchQuery: ($, { value }) => $.evolve({ searchQuery: value }),
		PickedStatusFilter: ($, { value }) => (isStatusFilter(value) ? $.evolve({ statusFilter: value }) : $.model),
		PickedSort: ($, { value }) => (isSort(value) ? $.evolve({ sort: value }) : $.model),
		ClickedCancelDismiss: ($) => $.evolve({ shardToDismiss: null }),
		RequestedCloseDismissDialog: ($) => $.evolve({ shardToDismiss: null }),
		PressedCancelShortcut: ($) => $.evolve({ shardToDismiss: null }),
		ClickedConfirmDismiss: ($) =>
			$.model.shardToDismiss === null
				? $.model
				: $.evolve({ shardToDismiss: null }).emit(
						ContextShardsTableEvents.RequestedDismiss({ shardId: $.model.shardToDismiss }),
					),
		PressedConfirmShortcut: ($) =>
			$.model.shardToDismiss === null
				? $.model
				: $.evolve({ shardToDismiss: null }).emit(
						ContextShardsTableEvents.RequestedDismiss({ shardId: $.model.shardToDismiss }),
					),
	},
	subscriptions: ({ model }) => [
		model.shardToDismiss !== null &&
			Subscription.make(
				'dismiss-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.CONTEXT_SHARD_DISMISS_DIALOG,
					rootScopeDisabled: true,
					componentName: 'ContextShardDismissDialog',
				}),
			),
		model.shardToDismiss !== null &&
			Subscription.make(
				'confirm-hotkey',
				hotkeyStream('mod+enter', DISMISS_HOTKEY_OPTIONS).pipe(
					Stream.map(() => ContextShardsTableMessage.PressedConfirmShortcut()),
				),
			),
		model.shardToDismiss !== null &&
			Subscription.make(
				'cancel-hotkey',
				hotkeyStream('escape', DISMISS_HOTKEY_OPTIONS).pipe(
					Stream.map(() => ContextShardsTableMessage.PressedCancelShortcut()),
				),
			),
	],
	view: (h, model) => {
		const { rows, pendingShardId } = h.props
		const dismissDialogOpen = model.shardToDismiss !== null

		if (rows.length === 0) {
			return h.div
				.class('border border-dashed border-border p-6 text-sm text-muted-foreground')
				.children('No context shards have been released to your organization yet.')
		}

		const normalizedSearchQuery = model.searchQuery.trim().toLocaleLowerCase()
		const filteredRows = rows.filter(
			(row) =>
				row.shardText.toLocaleLowerCase().includes(normalizedSearchQuery) &&
				(model.statusFilter === 'all' || row.state === model.statusFilter),
		)
		const visibleRows = sortShards(
			filteredRows.filter((row) => row.state !== 'dismissed'),
			model.sort,
		)
		const dismissedRows = sortShards(
			filteredRows.filter((row) => row.state === 'dismissed'),
			model.sort,
		)

		const SORT_ITEMS = itemsOf(sortLabels)
		const STATUS_ITEMS = itemsOf(statusFilterLabels)

		// Both selects draw their popups inside the filter row, before their triggers.
		const filterRow: Content = Select(h, {
			key: 'status-filter',
			props: { items: STATUS_ITEMS, value: model.statusFilter },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => undefined,
				Picked: ({ value }) => ContextShardsTableMessage.PickedStatusFilter({ value }),
			},
			view: (statusSelect) => {
				const sortRow: Content = Select(h, {
					key: 'sort',
					props: { items: SORT_ITEMS, value: model.sort },
					onEmit: {
						RequestedOpen: () => undefined,
						RequestedClose: () => undefined,
						Picked: ({ value }) => ContextShardsTableMessage.PickedSort({ value }),
					},
					view: (sortSelect) =>
						h.div.class('flex flex-col gap-2 pb-3 sm:flex-row').children(
							h.div.class('relative min-w-0 flex-1').children(
								Icon(h, 'Search', Search, {
									class: 'pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground',
								}),
								Input(h, { class: 'h-8 pl-8 text-xs' })
									.attrs({
										placeholder: 'Search context shards...',
										'aria-label': 'Search context shards',
									})
									.value(model.searchQuery)
									.on('input', ({ value }) =>
										ContextShardsTableMessage.UpdatedSearchQuery({ value }),
									),
							),
							SelectContent(h, statusSelect, {
								children: STATUS_ITEMS.map((item) =>
									SelectItem(h, statusSelect, { value: item.value, children: [item.label] }),
								),
							}),
							SelectTrigger(h, statusSelect, {
								size: 'sm',
								class: 'w-full text-xs sm:w-36',
								children: [SelectValue(h, statusSelect)],
							}).attr('aria-label', 'Filter context shards by status'),
							SelectContent(h, sortSelect, {
								children: SORT_ITEMS.map((item) =>
									SelectItem(h, sortSelect, { value: item.value, children: [item.label] }),
								),
							}),
							SelectTrigger(h, sortSelect, {
								size: 'sm',
								class: 'w-full text-xs sm:w-36',
								children: [SelectValue(h, sortSelect)],
							}).attr('aria-label', 'Sort context shards'),
						),
				})
				return sortRow
			},
		})

		const list: Content = h.div
			.class('min-w-0')
			.children(
				filteredRows.length === 0
					? h.div
							.class('p-6 text-center text-sm text-muted-foreground')
							.children('No context shards match your filters.')
					: [
							h.div
								.class(
									'hidden grid-cols-[minmax(0,1fr)_5rem_8rem] gap-x-4 border-b border-border px-4 py-1 text-sm font-medium uppercase tracking-wider text-accent sm:grid',
								)
								.children(
									h.span.children('Memory'),
									h.span.children('Created'),
									h.span.attr('aria-hidden', 'true'),
								),
							shardGroup(h, visibleRows, pendingShardId),
							dismissedShardGroup(h, dismissedRows, pendingShardId),
						],
			)

		const isMac = typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')
		const dismissDialog: Content = Dialog(h, {
			props: { open: dismissDialogOpen },
			// Radix's onEscapeKeyDown was cancelled: the Escape hotkey closes the dialog.
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' ? undefined : ContextShardsTableMessage.RequestedCloseDismissDialog(),
			},
			view: (dialog) => {
				const header: Content = DialogHeader(h).children(
					DialogTitle(h, dialog, { class: 'flex items-center gap-2 text-destructive' }).children(
						Icon(h, 'Trash2', Trash2, { class: 'size-4' }),
						'Dismiss context shard?',
					),
					DialogDescription(h, dialog).children(
						'Are you sure you want to dismiss this shard? It will no longer be used in your sessions. You can restore it later.',
					),
				)
				const footer: Content = DialogFooter(h).children(
					Button(h, { variant: 'secondary' })
						.on('click', () => ContextShardsTableMessage.ClickedCancelDismiss())
						.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
					Button(h, { variant: 'destructive' })
						.on('click', () => ContextShardsTableMessage.ClickedConfirmDismiss())
						.children(
							Icon(h, 'Trash2', Trash2, { class: 'size-4' }),
							'Dismiss',
							KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
								isMac ? '⌘+ENTER' : 'Ctrl+ENTER',
							),
						),
				)
				// DialogContent's popup parts are typed with an open requirement; closing it here keeps the component mountable.
				const content: Content | undefined = DialogContent(h, dialog, { children: [header, footer] })
				return content ?? h.text('')
			},
		})

		return h.div.children(filterRow, list, dismissDialog)
	},
})
