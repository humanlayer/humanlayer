import { Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema, Stream } from 'effect'
import { MessageSquareText } from 'lucide'

import { useArtifactListFocusStore } from '@/hooks/stores/artifactListFocusStore'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { groupArtifactsByDocumentType } from '@/utils/artifact-document-type'
import { getArtifactIconNode } from '@/utils/artifact-icon.ui'
import type { ArtifactCategory, SessionArtifact } from '@/utils/sidebar-transforms'

export const categoryConfig: Record<
	ArtifactCategory,
	{
		label: string
		borderColor: string
		hoverBg: string
		hoverBorder: string
		focusedBg: string
		focusedBorder: string
		focusedBar: string
	}
> = {
	source: {
		label: 'Source',
		borderColor: 'border-[var(--terminal-accent)]/40',
		hoverBg: 'hover:bg-[var(--terminal-accent)]/10',
		hoverBorder: 'hover:border-[var(--terminal-accent)]/70',
		focusedBg: 'bg-[var(--terminal-accent)]/10',
		focusedBorder: 'border-[var(--terminal-accent)]/70',
		focusedBar: 'before:bg-[var(--terminal-accent)]',
	},
	edited: {
		label: 'Edited',
		borderColor: 'border-[var(--terminal-warning)]/40',
		hoverBg: 'hover:bg-[var(--terminal-warning)]/10',
		hoverBorder: 'hover:border-[var(--terminal-warning)]/70',
		focusedBg: 'bg-[var(--terminal-warning)]/10',
		focusedBorder: 'border-[var(--terminal-warning)]/70',
		focusedBar: 'before:bg-[var(--terminal-warning)]',
	},
	new: {
		label: 'New',
		borderColor: 'border-[var(--terminal-success)]/40',
		hoverBg: 'hover:bg-[var(--terminal-success)]/10',
		hoverBorder: 'hover:border-[var(--terminal-success)]/70',
		focusedBg: 'bg-[var(--terminal-success)]/10',
		focusedBorder: 'border-[var(--terminal-success)]/70',
		focusedBar: 'before:bg-[var(--terminal-success)]',
	},
	unreferenced: {
		label: 'Unreferenced',
		borderColor: 'border-[var(--terminal-fg-dim)]/40',
		hoverBg: 'hover:bg-[var(--terminal-fg-dim)]/10',
		hoverBorder: 'hover:border-[var(--terminal-fg-dim)]/70',
		focusedBg: 'bg-[var(--terminal-fg-dim)]/10',
		focusedBorder: 'border-[var(--terminal-fg-dim)]/70',
		focusedBar: 'before:bg-[var(--terminal-fg-dim)]',
	},
}

export function getArtifactDisplayPath(path: string): string {
	const normalizedPath = path.replace(/^\.\//, '')
	const taskPathMatch = normalizedPath.match(/(?:^|\/)\.humanlayer\/tasks\/[^/]+\/(.+)$/)
	return taskPathMatch?.[1] ?? normalizedPath
}

const ArtifactListFocusMessage = UiSchema.TaggedEnum({
	ChangedRightPaneFocus: { focused: Schema.Boolean },
	ChangedFocusedArtifact: { id: Schema.NullOr(Schema.String), index: Schema.NullOr(Schema.Number) },
})

// The artifact list's cursor (`useFocusStore` and `useArtifactListFocusStore`), shared with the rows through its parts:
// a row is focused when the right pane has focus and the cursor sits on its id and index.
// Draw the list inside `ArtifactListFocus(h, { view: (focus) => ... })` and ask `focus.isFocused(id, index)`.
export const ArtifactListFocus = Html.component({
	name: 'UiArtifactListFocus',
	props: Schema.Struct({}),
	model: Schema.Struct({
		rightPaneFocused: Schema.Boolean,
		focusedArtifactId: Schema.NullOr(Schema.String),
		focusedArtifactIndex: Schema.NullOr(Schema.Number),
	}),
	message: ArtifactListFocusMessage,
}).make({
	init: ($) =>
		$.set({
			rightPaneFocused: useFocusStore.getState().focusedArea === FOCUSED_AREAS.RIGHT_PANE,
			focusedArtifactId: useArtifactListFocusStore.getState().focusedArtifactId,
			focusedArtifactIndex: useArtifactListFocusStore.getState().focusedArtifactIndex,
		}),
	update: {
		ChangedRightPaneFocus: ($, { focused }) => $.evolve({ rightPaneFocused: focused }),
		ChangedFocusedArtifact: ($, { id, index }) => $.evolve({ focusedArtifactId: id, focusedArtifactIndex: index }),
	},
	subscriptions: () => [
		Subscription.make(
			'right-pane-focus',
			zustandStream(useFocusStore, (state) => state.focusedArea === FOCUSED_AREAS.RIGHT_PANE).pipe(
				Stream.map((focused) => ArtifactListFocusMessage.ChangedRightPaneFocus({ focused })),
			),
		),
		Subscription.make(
			'focused-artifact',
			zustandStream(useArtifactListFocusStore, (state) => state).pipe(
				Stream.map((state) =>
					ArtifactListFocusMessage.ChangedFocusedArtifact({
						id: state.focusedArtifactId,
						index: state.focusedArtifactIndex,
					}),
				),
			),
		),
	],
	parts: (_p, model) => ({
		isFocused: (id: string | undefined, index: number) =>
			id !== undefined &&
			model.rightPaneFocused &&
			model.focusedArtifactId === id &&
			model.focusedArtifactIndex === index,
	}),
})

export interface ArtifactsListPureInput<Msg> {
	readonly key?: string | undefined
	readonly artifacts: readonly SessionArtifact[]
	readonly onArtifactClick: (artifactId: string) => NoInfer<Msg> | undefined
	readonly class?: string | undefined
	// Drawn at the bottom of the scrollable list, beneath the last artifact.
	readonly footerActions?: View.Input<Msg> | undefined
	// The footer element itself, for content that must draw its own parent (`TrashDropdown`'s popup sits beside its trigger).
	readonly footer?: View.Input<Msg> | undefined
	// Wraps a row's button (a context menu or popover trigger): the row is `<li>{attachMenu(artifact, button)}</li>`.
	readonly attachMenu?: ((artifact: SessionArtifact, button: ArtifactRowButton<Msg>) => View.Input<Msg>) | undefined
	// Artifacts segmented by read/write/edit category headers (default true) or a flat list.
	readonly segmentByReadWriteEdit?: boolean | undefined
	// Artifacts grouped by their frontmatter document type instead.
	readonly groupByFrontmatterType?: boolean | undefined
	// When given, the "grouped" toggle is drawn in the header.
	readonly onGroupByFrontmatterTypeChange?: ((grouped: boolean) => NoInfer<Msg> | undefined) | undefined
	// Artifact id to count of open unresolved comments.
	readonly commentCounts: Readonly<Record<string, number>>
	// `'artifact-list'` reads the app's row cursor; without it every row is unfocused.
	readonly focusCursor?: 'artifact-list' | undefined
	readonly onArtifactPointerDown?: ((artifactId: string, index: number) => NoInfer<Msg> | undefined) | undefined
	readonly onArtifactPointerEnter?: ((artifactId: string, index: number) => NoInfer<Msg> | undefined) | undefined
}

type IsFocused = (id: string | undefined, index: number) => boolean

const unfocused: IsFocused = () => false

interface ArtifactRowButtonInput<Msg> {
	readonly artifact: SessionArtifact
	readonly category: ArtifactCategory
	readonly rowIndex: number
	readonly isFocused: boolean
	readonly commentCount: number
	readonly onClick: () => Msg | undefined
	readonly onPointerDown: () => Msg | undefined
	readonly onPointerEnter: () => Msg | undefined
}

const ArtifactRowButton = <Msg>(h: Html.H<Msg>, row: ArtifactRowButtonInput<Msg>) => {
	const { artifact, category, rowIndex, isFocused, commentCount } = row
	const { borderColor, hoverBg, hoverBorder, focusedBg, focusedBorder, focusedBar } = categoryConfig[category]
	const displayPath = getArtifactDisplayPath(artifact.path)
	const itemIcon = getArtifactIconNode(h, { fileName: displayPath, category, storageType: artifact.storageType })
	const hasComments = commentCount > 0

	return (
		h.button
			.attrs({
				type: 'button',
				'data-artifact-list-row-id': artifact.id,
				'data-artifact-list-row-index': String(rowIndex),
				'data-artifact-list-focused': isFocused ? 'true' : undefined,
			})
			.class(
				cn(
					'relative flex items-center gap-3 w-full rounded-none text-left',
					'py-2 pl-3 pr-10 border cursor-pointer',
					borderColor,
					'bg-transparent',
					hoverBg,
					hoverBorder,
					'active:opacity-80',
					'transition-colors',
					'text-[var(--terminal-fg)]',
					isFocused && [
						focusedBg,
						focusedBorder,
						focusedBar,
						"before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:content-['']",
					],
				),
			)
			.on('pointerdown', row.onPointerDown)
			// The kit has no `pointerenter`: `mouseenter` is its non-bubbling hover.
			.on('mouseenter', row.onPointerEnter)
			.on('click', row.onClick)
			.children(
				itemIcon,
				h.span.class('truncate text-xs flex-1 min-w-0').children(displayPath),
				h.span
					.class(
						cn(
							'ml-auto flex items-center gap-1 text-xs flex-shrink-0',
							hasComments ? 'opacity-100' : 'opacity-30',
						),
					)
					.children(
						Icon(h, 'MessageSquareText', MessageSquareText, { class: 'h-3 w-3' }),
						h.span.class('tabular-nums').children(String(commentCount)),
					),
			)
	)
}

// What `attachMenu` gets: the row's button, an element builder to wrap or decorate.
export type ArtifactRowButton<Msg> = ReturnType<typeof ArtifactRowButton<Msg>>

const ArtifactsListBody = <Msg>(h: Html.H<Msg>, input: ArtifactsListPureInput<Msg>, isFocused: IsFocused) => {
	const { artifacts, segmentByReadWriteEdit = true, groupByFrontmatterType = false } = input
	let artifactRenderIndex = 0

	const renderArtifactItem = (artifact: SessionArtifact, category: ArtifactCategory) => {
		const rowIndex = artifactRenderIndex++
		const button = ArtifactRowButton(h, {
			artifact,
			category,
			rowIndex,
			isFocused: input.focusCursor !== undefined && isFocused(artifact.id, rowIndex),
			commentCount: artifact.id ? (input.commentCounts[artifact.id] ?? 0) : 0,
			onClick: () => (artifact.id ? input.onArtifactClick(artifact.id) : undefined),
			onPointerDown: () => (artifact.id ? input.onArtifactPointerDown?.(artifact.id, rowIndex) : undefined),
			onPointerEnter: () => (artifact.id ? input.onArtifactPointerEnter?.(artifact.id, rowIndex) : undefined),
		})
		return h.li.key(artifact.path).children(input.attachMenu ? input.attachMenu(artifact, button) : button)
	}

	// Rendered on its own header row, beneath the counts / header actions
	const groupToggle = input.onGroupByFrontmatterTypeChange
		? h.label
				.attr('for', 'artifacts-group-by-type-switch')
				.class('flex items-center gap-1.5 text-xs uppercase tracking-wide text-[var(--terminal-fg-dim)]')
				.children(
					Switch(h, {
						checked: groupByFrontmatterType,
						onCheckedChange: input.onGroupByFrontmatterTypeChange,
					}).attr('id', 'artifacts-group-by-type-switch'),
					h.span.children('Grouped'),
				)
		: null

	const emptyState =
		artifacts.length === 0
			? h.div
					.class(
						'text-[var(--terminal-fg-dim)] text-xs py-4 text-center border border-dashed border-[var(--terminal-fg-dim)]/30',
					)
					.children('No artifacts yet')
			: null

	const footer =
		input.footer ??
		(input.footerActions ? h.div.class('mt-2 flex items-center justify-end').children(input.footerActions) : null)

	// Grouped by frontmatter document type: one section per type (research, plan, …).
	// Each artifact keeps its own read/write category color as a secondary label.
	if (groupByFrontmatterType) {
		const groups = groupArtifactsByDocumentType([...artifacts])
		return h.div.class(cn('flex flex-col h-full font-mono', input.class)).children(
			groupToggle && h.header.class('flex flex-col gap-1 mb-3 flex-shrink-0').children(groupToggle),
			h.div.class('flex-1 overflow-y-auto min-h-0 space-y-4').children(
				groups.map((group) =>
					h.section
						.key(group.type ?? 'untyped')
						.children(
							h.h3
								.class(
									'text-xs font-medium text-[var(--terminal-fg-dim)] mb-2 uppercase tracking-wider',
								)
								.children(`${group.label} (${group.items.length})`),
							h.ul
								.class('space-y-1.5')
								.children(
									group.items.map((artifact) =>
										renderArtifactItem(artifact, artifact.categories[0] ?? 'unreferenced'),
									),
								),
						),
				),
				emptyState,
				footer,
			),
		)
	}

	// Flat list: all artifacts in a single unsegmented list
	if (!segmentByReadWriteEdit) {
		return h.div
			.class(cn('flex flex-col h-full font-mono', input.class))
			.children(
				groupToggle && h.header.class('flex flex-col gap-1 mb-3 flex-shrink-0').children(groupToggle),
				h.div
					.class('flex-1 overflow-y-auto min-h-0')
					.children(
						h.ul
							.class('space-y-1.5')
							.children(
								artifacts.map((artifact) =>
									renderArtifactItem(artifact, artifact.categories[0] ?? 'unreferenced'),
								),
							),
						emptyState,
						footer,
					),
			)
	}

	const byCategory = {
		source: artifacts.filter((a) => a.categories.includes('source')),
		edited: artifacts.filter((a) => a.categories.includes('edited')),
		new: artifacts.filter((a) => a.categories.includes('new')),
		unreferenced: artifacts.filter((a) => a.categories.includes('unreferenced')),
	}

	const sourceCount = byCategory.source.length
	const editedCount = byCategory.edited.length
	const newCount = byCategory.new.length
	const unreferencedCount = byCategory.unreferenced.length

	return h.div.class(cn('flex flex-col h-full font-mono', input.class)).children(
		h.header.class('flex flex-col gap-1 mb-3 flex-shrink-0').children(
			h.div
				.class('flex items-center gap-2')
				.children(
					h.div
						.class('text-xs text-[var(--terminal-fg-dim)]')
						.children(
							h.span.class('text-[var(--terminal-accent)]').children(`${sourceCount} src`),
							' · ',
							h.span.class('text-[var(--terminal-warning)]').children(`${editedCount} edit`),
							' · ',
							h.span.class('text-[var(--terminal-success)]').children(`${newCount} new`),
							unreferencedCount > 0
								? [
										' · ',
										h.span
											.class('text-[var(--terminal-fg-dim)]')
											.children(`${unreferencedCount} other`),
									]
								: null,
						),
				),
			// React held the label at a different child index here, so a layout switch remounted it and dropped focus.
			groupToggle?.key('segmented-group-toggle') ?? null,
		),
		h.div.class('flex-1 overflow-y-auto min-h-0 space-y-4').children(
			(['new', 'edited', 'source', 'unreferenced'] as const).map((category) => {
				const items = byCategory[category]
				if (items.length === 0) {
					return null
				}
				const { label } = categoryConfig[category]
				return h.section
					.key(category)
					.children(
						h.h3
							.class('text-xs font-medium text-[var(--terminal-fg-dim)] mb-2 uppercase tracking-wider')
							.children(`${label} (${items.length})`),
						h.ul
							.class('space-y-1.5')
							.children(items.map((artifact) => renderArtifactItem(artifact, category))),
					)
			}),
			emptyState,
			footer,
		),
	)
}

// The artifact list: `ArtifactsListPure(h, { artifacts, commentCounts, onArtifactClick: (id) => msg, ... })` returns its root
// `div`. `attachMenu` gets each row's button builder and returns the node that goes in the row's `li`, so a context menu
// can wrap it; the menu's own owner needs a `key` per row. Give `focusCursor: 'artifact-list'` to draw the keyboard
// cursor from the stores (the list then draws an `ArtifactListFocus` owner, so draw the list once per `key`).
export const ArtifactsListPure = <Msg>(h: Html.H<Msg>, input: ArtifactsListPureInput<Msg>) =>
	input.focusCursor === undefined
		? ArtifactsListBody(h, input, unfocused)
		: ArtifactListFocus(h, {
				key: input.key,
				props: {},
				view: (focus) => ArtifactsListBody(h, input, focus.isFocused),
			})
