import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Match, Queue, Schema, Stream } from 'effect'

import { openModal } from '@/minimalist/lib/modal'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

import {
	actionResultsOf,
	documentResultsOf,
	type PaletteItem,
	type PaletteRead,
	type PaletteRun,
	type PaletteUi,
	paletteIcon,
	paletteReadStream,
	runPaletteEffect,
	taskResultsOf,
} from './PaletteItems.ui'

const SECTIONS = [
	{ label: 'Tasks', key: 'tasks' },
	{ label: 'Documents', key: 'documents' },
	{ label: 'Actions', key: 'actions' },
] as const

// Modal: it focuses the search field, keeps focus inside, the page behind is inert, and Escape cancels. Closing hands focus back.
// A press that lands on the dialog itself is on the backdrop around it: that is reported, as the React dialog's `onMouseDown` did.
export const HoldPalette = Mount.makeStream('HoldPalette', {}, (dialog: HTMLDialogElement) =>
	Stream.callback<void>(
		Effect.fnUntraced(function* (queue) {
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					const close = openModal(dialog)
					const onMouseDown = (event: MouseEvent) => {
						if (event.target === dialog) {
							Queue.offerUnsafe(queue, undefined)
						}
					}
					dialog.addEventListener('mousedown', onMouseDown)
					return () => {
						dialog.removeEventListener('mousedown', onMouseDown)
						close()
					}
				}),
				(release) => Effect.sync(release),
			)
		}),
	),
)

// The row that is active scrolls into view, as the React row's `ref` did on every render it was active.
export const ScrollActiveRow = Mount.make(
	'ScrollActiveRow',
	{ args: { active: Schema.Boolean } },
	(row: HTMLElement, args, changes) =>
		Effect.sync(() => {
			if (args.active) {
				row.scrollIntoView({ block: 'nearest' })
			}
		}).pipe(
			Effect.andThen(
				Stream.runForEach(changes, ({ active }) =>
					Effect.sync(() => {
						if (active) {
							row.scrollIntoView({ block: 'nearest' })
						}
					}),
				),
			),
			Effect.as(Component.noop),
		),
)

// Runs the picked item's effect where it outlives the palette, which closes the moment an item is picked.
const RunPaletteItem = Command.make(
	'app/minimalist/RunPaletteItem',
	{ args: { run: opaque<PaletteRun>() } },
	({ run }) => runPaletteEffect(run).pipe(Effect.as(Component.noop)),
)

const PaletteProps = Schema.Struct({})

const PaletteMessage = UiSchema.TaggedEnum({
	ChangedRead: { read: opaque<PaletteRead>() },
	UpdatedQuery: { value: Schema.String },
	PressedArrowDown: {},
	PressedArrowUp: {},
	// An item was chosen by Enter on the active row, ⌘1-9 on a task, or a click.
	RequestedPickItem: { id: Schema.String },
	CancelledDialog: {},
	PressedBackdrop: {},
})

type Results = {
	readonly tasks: PaletteItem[]
	readonly documents: PaletteItem[]
	readonly actions: PaletteItem[]
}

const NO_RESULTS: Results = { tasks: [], documents: [], actions: [] }

// What the three hooks returned, from the one read and the `UiProvider`'s values.
const resultsOf = (read: PaletteRead | null, query: string, ui: PaletteUi): Results =>
	read === null
		? NO_RESULTS
		: {
				tasks: taskResultsOf(read, query),
				documents: documentResultsOf(read, query, ui),
				actions: actionResultsOf(read, query, ui),
			}

const flatten = (results: Results): PaletteItem[] => [...results.tasks, ...results.documents, ...results.actions]

const rowId = (listId: string, itemId: string) => `${listId}-${itemId}`

const PaletteRow = (
	h: Html.H<typeof PaletteMessage.Type>,
	input: { readonly id: string; readonly item: PaletteItem; readonly active: boolean },
) => {
	const { id, item, active } = input
	return h.button
		.key(item.id)
		.attrs({
			type: 'button',
			id,
			role: 'option',
			'aria-selected': String(active),
			tabindex: '-1',
			'data-active': String(active),
		})
		.class('mi')
		.on('click', PaletteMessage.RequestedPickItem({ id: item.id }))
		.onMount(ScrollActiveRow({ active }))
		.children(
			item.icon ? paletteIcon(h, item.icon) : null,
			h.span.class('ell').children(item.label),
			h.span.class('sp'),
			item.detail ? h.span.class('d').children(item.detail) : null,
			item.kbd ? h.span.class('kbd').children(item.kbd) : null,
		)
}

/**
 * The palette, drawn only while it is open so the artifact and host queries don't run in the background. Run an item with
 * the `UiProvider`'s messages first, then its effect, then close.
 */
const Palette = Html.component({
	name: 'SearchPalettePanel',
	props: PaletteProps,
	model: Schema.Struct({
		query: Schema.String,
		active: Schema.Number,
		read: Schema.NullOr(opaque<PaletteRead>()),
	}),
	message: PaletteMessage,
	events: UiSchema.TaggedEnum({}),
	restore: false,
	reads: { ui: UiProvider },
}).make({
	init: () => ({ query: '', active: 0, read: null }),
	update: {
		ChangedRead: ($, { read }) => $.evolve({ read }),
		UpdatedQuery: ($, { value }) => $.evolve({ query: value, active: 0 }),
		PressedArrowDown: ($) =>
			$.evolve({
				active: (index) =>
					Math.min(flatten(resultsOf($.model.read, $.model.query, $.reads.ui)).length - 1, index + 1),
			}),
		PressedArrowUp: ($) => $.evolve({ active: (index) => Math.max(0, index - 1) }),
		RequestedPickItem: ($, { id }) => {
			const item = flatten(resultsOf($.model.read, $.model.query, $.reads.ui)).find((entry) => entry.id === id)
			if (item === undefined) {
				return $.model
			}
			// What the React `pick` did: run the item, hand its `UiProvider` messages over, close.
			const closing = $.run(RunPaletteItem.make({ run: item.run })).send(
				UiProvider,
				UiStateMessage.ChangedSearchOpen({ open: false }),
			)
			return item.run.ui.reduce(
				(step, message) =>
					// The two closing messages are the `UiProvider`'s own: no palette item sends them.
					Match.value(message).pipe(
						Match.tags({ ClosedTaskSidebar: () => step, ClosedSidebar: () => step }),
						Match.orElse((received) => step.send(UiProvider, received)),
					),
				closing,
			)
		},
		CancelledDialog: ($) => $.send(UiProvider, UiStateMessage.ChangedSearchOpen({ open: false })),
		PressedBackdrop: ($) => $.send(UiProvider, UiStateMessage.ChangedSearchOpen({ open: false })),
	},
	subscriptions: () => [
		Subscription.make(
			'palette',
			paletteReadStream().pipe(Stream.map((read) => PaletteMessage.ChangedRead({ read }))),
		),
	],
	view: (h, model) => {
		const { query, active, read } = model
		const results = resultsOf(read, query, h.reads.ui)
		const items = flatten(results)
		const activeItem = items[active]
		const listId = h.id('palette-list')
		return h.dialog
			.class('pop palette')
			.attr('aria-label', 'Search')
			.on('cancel', () => PaletteMessage.CancelledDialog(), { preventDefault: 'always' })
			.onMount(HoldPalette({}).pipe(Mount.map(() => PaletteMessage.PressedBackdrop())))
			.children(
				h.input
					.attrs({
						role: 'combobox',
						'aria-expanded': String(items.length > 0),
						'aria-autocomplete': 'list',
						'aria-controls': listId,
						'aria-label': 'Search tasks, documents and actions',
						placeholder: 'Search tasks, documents and actions',
					})
					.attr('aria-activedescendant', activeItem ? rowId(listId, activeItem.id) : undefined)
					.value(query)
					.on('input', ({ value }) => PaletteMessage.UpdatedQuery({ value }))
					.on(
						'keydown',
						(press) => {
							if (press.key === 'ArrowDown') {
								return PaletteMessage.PressedArrowDown()
							}
							if (press.key === 'ArrowUp') {
								return PaletteMessage.PressedArrowUp()
							}
							if (press.key === 'Enter') {
								return activeItem ? PaletteMessage.RequestedPickItem({ id: activeItem.id }) : undefined
							}
							if ((press.meta || press.ctrl) && /^[1-9]$/.test(press.key)) {
								const task = results.tasks[Number(press.key) - 1]
								return task ? PaletteMessage.RequestedPickItem({ id: task.id }) : undefined
							}
							return undefined
						},
						{ preventDefault: true },
					),
				// Until the first read lands there is nothing to say yet.
				items.length === 0 && read !== null
					? h.div.class('palette-empty').attr('role', 'status').children('No matches')
					: null,
				h.div
					.class('palette-body')
					.attrs({ id: listId, role: 'listbox', 'aria-label': 'Results' })
					.attr('hidden', items.length === 0 ? '' : undefined)
					.children(
						SECTIONS.map(({ label, key }) =>
							results[key].length > 0
								? h.div
										.key(label)
										.attrs({ role: 'group', 'aria-label': label })
										.children(
											h.div.class('lbl').children(label),
											results[key].map((item) =>
												PaletteRow(h, {
													id: rowId(listId, item.id),
													item,
													active: activeItem?.id === item.id,
												}),
											),
										)
								: null,
						),
					),
			)
	},
})

/**
 * The search palette: nothing while closed, the palette while the `UiProvider` says `searchOpen`. Draw it under a `UiProvider`:
 *   SearchPalette(h, { props: {} })
 */
export const SearchPalette = Html.component({
	name: 'SearchPalette',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
	reads: { ui: UiProvider },
}).make({
	init: () => ({}),
	update: {},
	view: (h) => (h.reads.ui.searchOpen ? Palette(h, { props: {} }) : h.text('')),
})
