import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { openCommentRowsStream, artifactCommentCounts } from '@/hooks/live-queries/useArtifactCommentCounts.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { useArtifactListFocusStore } from '@/hooks/stores/artifactListFocusStore'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { ARTIFACTS_GROUP_BY_TYPE_KEY } from '@/lib/preferences'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

import { ArtifactContextMenu } from './ArtifactContextMenu.ui'
import { ArtifactsListPure } from './ArtifactsListPure.ui'
import { TrashDropdown } from './TrashDropdown.ui'

const ROW_SELECTOR = '[data-artifact-list-row-id]'

const INTERACTIVE_SELECTOR = 'button, a, input, textarea, select, [contenteditable="true"], [role="button"]'

// `useLocalStorage<boolean>` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this, which keeps both worlds in step.
const readStoredJson = (key: string): string | null => window.localStorage.getItem(key)

const writeStoredJson = (key: string, value: unknown) => {
	const stringified = JSON.stringify(value)
	window.localStorage.setItem(key, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key, newValue: stringified }))
}

const storedJsonStream = (key: string): Stream.Stream<string | null> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: () => readStoredJson(key),
	})

// An unreadable value is the hook's initial value, `false`.
const groupedOf = (raw: string | null): boolean => {
	if (raw === null) {
		return false
	}
	try {
		const parsed: unknown = JSON.parse(raw)
		return parsed === true
	} catch {
		return false
	}
}

// The list's root, which the list marks with its own id: the hotkeys and pointer handlers read the rows in its DOM order.
const rootOf = (listId: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(`[data-wired-artifacts-list="${listId}"]`)

const rowsOf = (root: HTMLElement | null): HTMLElement[] =>
	root === null ? [] : Array.from(root.querySelectorAll<HTMLElement>(ROW_SELECTOR))

const artifactIdsInVisualOrder = (root: HTMLElement | null): string[] =>
	rowsOf(root)
		.map((row) => row.dataset.artifactListRowId)
		.filter((id): id is string => Boolean(id))

const listInteractiveChildOwnsKeyboard = (listId: string, event: KeyboardEvent): boolean => {
	const root = rootOf(listId)
	const activeElement = event.view?.document.activeElement ?? document.activeElement
	if (activeElement instanceof HTMLElement && activeElement.hasAttribute('data-artifact-list-row-id')) {
		return false
	}
	return Boolean(
		root &&
		activeElement instanceof HTMLElement &&
		root.contains(activeElement) &&
		activeElement.matches(INTERACTIVE_SELECTOR),
	)
}

// The focused row's id, when the cursor still points at that row's place in the list.
const focusedArtifactToOpen = (listId: string): string | null => {
	const { focusedArtifactId, focusedArtifactIndex } = useArtifactListFocusStore.getState()
	if (
		focusedArtifactId &&
		focusedArtifactIndex !== null &&
		artifactIdsInVisualOrder(rootOf(listId))[focusedArtifactIndex] === focusedArtifactId
	) {
		return focusedArtifactId
	}
	return null
}

// The callback ref of the list root: reconcile the cursor after the new DOM commits, and clear it when the root goes or
// the list's structure changes (the ref callback changed identity with the key).
const TrackArtifactList = Mount.makeStream(
	'TrackArtifactList',
	{ args: { structureKey: Schema.String } },
	(root: HTMLElement, _args, changes) => {
		let first = true
		return changes.pipe(
			Stream.map(({ structureKey }) => structureKey),
			Stream.changes,
			Stream.tap(() =>
				Effect.sync(() => {
					if (!first) {
						useArtifactListFocusStore.getState().clearFocus()
					}
					first = false
					useArtifactListFocusStore.getState().reconcileArtifactIds(artifactIdsInVisualOrder(root))
				}),
			),
			Stream.drain,
			Stream.ensuring(Effect.sync(() => useArtifactListFocusStore.getState().clearFocus())),
		)
	},
)

export const WiredArtifactsListProps = Schema.Struct({
	artifacts: opaque<ReadonlyArray<SessionArtifact>>(),
	className: Schema.optional(Schema.String),
	taskId: Schema.String,
	// Always supplied by the live caller; `undefined` when the viewer's identity is not yet known.
	currentUserId: Schema.UndefinedOr(Schema.String),
	deletedArtifacts: opaque<ReadonlyArray<TaskArtifact>>(),
	// When true, artifacts are segmented by read/write/edit category headers; when false, a flat list.
	segmentByReadWriteEdit: Schema.Boolean,
	// When true, the current user can delete any artifact in this list (e.g. task edit access).
	canDeleteAnyArtifact: Schema.UndefinedOr(Schema.Boolean),
})

export const WiredArtifactsListEvents = UiSchema.TaggedEnum({
	// `onArtifactClick(artifactId)`.
	RequestedOpenArtifact: { artifactId: Schema.String },
	// `onDeletedArtifactClick?.(artifactId)`.
	RequestedOpenDeletedArtifact: { artifactId: Schema.String },
})

const WiredArtifactsListMessage = UiSchema.TaggedEnum({
	ChangedOpenCommentRows: { rows: opaque<ReadonlyArray<{ readonly artifact_id: string }>>() },
	ChangedSelectedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedGroupByFrontmatterType: { grouped: Schema.Boolean },
	ClickedArtifact: { artifactId: Schema.String },
	ClickedDeletedArtifact: { artifactId: Schema.String },
	ToggledGroupByFrontmatterType: { grouped: Schema.Boolean },
	PressedNextKey: {},
	PressedPreviousKey: {},
	PressedEnterKey: {},
	PointerDownedArtifact: { artifactId: Schema.String, index: Schema.Number },
	PointerEnteredArtifact: { artifactId: Schema.String, index: Schema.Number },
	CompletedFindFocusedArtifact: { artifactId: Schema.NullOr(Schema.String) },
})

const WriteGroupByFrontmatterType = Command.make(
	'app/wired-artifacts-list/WriteGroupByFrontmatterType',
	{ args: { grouped: Schema.Boolean } },
	({ grouped }) =>
		Effect.sync(() => writeStoredJson(ARTIFACTS_GROUP_BY_TYPE_KEY, grouped)).pipe(Effect.as(Component.noop)),
)

// What `useLocalStorage` did on mount: write the default for a key nothing stored yet.
const EnsureGroupByFrontmatterType = Command.make('app/wired-artifacts-list/EnsureGroupByFrontmatterType', {}, () =>
	Effect.sync(() => {
		if (readStoredJson(ARTIFACTS_GROUP_BY_TYPE_KEY) === null) {
			writeStoredJson(ARTIFACTS_GROUP_BY_TYPE_KEY, false)
		}
	}).pipe(Effect.as(Component.noop)),
)

const ClearArtifactListFocus = Command.make('app/wired-artifacts-list/ClearArtifactListFocus', {}, () =>
	Effect.sync(() => useArtifactListFocusStore.getState().clearFocus()).pipe(Effect.as(Component.noop)),
)

const MoveCursor = Command.make(
	'app/wired-artifacts-list/MoveCursor',
	{ args: { listId: Schema.String, direction: Schema.Literals(['next', 'previous']) } },
	({ listId, direction }) =>
		Effect.sync(() => {
			const root = rootOf(listId)
			const artifactIds = artifactIdsInVisualOrder(root)
			const store = useArtifactListFocusStore.getState()
			if (direction === 'next') {
				store.focusNext(artifactIds)
			} else {
				store.focusPrevious(artifactIds)
			}

			const { focusedArtifactId: nextId, focusedArtifactIndex: nextIndex } = useArtifactListFocusStore.getState()
			const nextRow = rowsOf(root).find(
				(row) =>
					row.dataset.artifactListRowId === nextId && Number(row.dataset.artifactListRowIndex) === nextIndex,
			)
			nextRow?.scrollIntoView({ block: 'nearest' })
			nextRow?.focus({ preventScroll: true })
			return Component.noop
		}),
)

const FindFocusedArtifact = Command.make(
	'app/wired-artifacts-list/FindFocusedArtifact',
	{ args: { listId: Schema.String } },
	({ listId }) =>
		Effect.sync(() =>
			WiredArtifactsListMessage.CompletedFindFocusedArtifact({ artifactId: focusedArtifactToOpen(listId) }),
		),
)

const FocusArtifactRow = Command.make(
	'app/wired-artifacts-list/FocusArtifactRow',
	{
		args: {
			listId: Schema.String,
			artifactId: Schema.String,
			index: Schema.Number,
			focusRightPane: Schema.Boolean,
		},
	},
	({ listId, artifactId, index, focusRightPane }) =>
		Effect.sync(() => {
			if (artifactIdsInVisualOrder(rootOf(listId))[index] === artifactId) {
				useArtifactListFocusStore.getState().setFocusedArtifact(artifactId, index, 'pointer')
			}
			if (focusRightPane) {
				useFocusStore.getState().focusRightPane()
			}
			return Component.noop
		}),
)

const HOTKEY_SCOPE_LIST = [HOTKEY_SCOPES.SESSION_DETAIL, HOTKEY_SCOPES.TASK_DETAIL]

const hotkeyOptions = (listId: string) => ({
	area: 'RIGHT_PANE' as const,
	scopes: HOTKEY_SCOPE_LIST,
	preventDefault: true,
	ignoreEventWhen: (event: KeyboardEvent) => listInteractiveChildOwnsKeyboard(listId, event),
})

// The artifact list the sidebar draws: the pure list with the comment counts, the grouping preference, the keyboard cursor
// (j, k, enter), a context menu per row and the deleted artifacts' menu. It draws `div.contents` around the list and marks it
// with its own id so the key and pointer handlers find the rows.
// Draw it as `WiredArtifactsList(h, { props: { artifacts, taskId, ... }, onEmit: { RequestedOpenArtifact, RequestedOpenDeletedArtifact } })`.
export const WiredArtifactsList = Html.component({
	name: 'WiredArtifactsList',
	props: WiredArtifactsListProps,
	model: Schema.Struct({
		listId: Schema.String,
		commentRows: opaque<ReadonlyArray<{ readonly artifact_id: string }>>(),
		selectedArtifactId: Schema.NullOr(Schema.String),
		groupByFrontmatterType: Schema.Boolean,
	}),
	message: WiredArtifactsListMessage,
	events: WiredArtifactsListEvents,
	restore: false,
}).make({
	init: ($) =>
		$.set({
			listId: `wired-artifacts-list-${crypto.randomUUID()}`,
			commentRows: [],
			selectedArtifactId: useArtifactViewerStore.getState().selectedArtifactId,
			groupByFrontmatterType: groupedOf(readStoredJson(ARTIFACTS_GROUP_BY_TYPE_KEY)),
		}).run(EnsureGroupByFrontmatterType.make({})),
	update: {
		ChangedOpenCommentRows: ($, { rows }) => $.evolve({ commentRows: rows }),
		ChangedSelectedArtifactId: ($, { artifactId }) => $.evolve({ selectedArtifactId: artifactId }),
		ChangedGroupByFrontmatterType: ($, { grouped }) => $.evolve({ groupByFrontmatterType: grouped }),
		// `handleArtifactOpen`: clear the cursor, then report the click.
		ClickedArtifact: ($, { artifactId }) =>
			$.evolve({})
				.run(ClearArtifactListFocus.make({}))
				.emit(WiredArtifactsListEvents.RequestedOpenArtifact({ artifactId })),
		ClickedDeletedArtifact: ($, { artifactId }) =>
			$.emit(WiredArtifactsListEvents.RequestedOpenDeletedArtifact({ artifactId })),
		ToggledGroupByFrontmatterType: ($, { grouped }) =>
			$.evolve({ groupByFrontmatterType: grouped }).run(WriteGroupByFrontmatterType.make({ grouped })),
		PressedNextKey: ($) => $.evolve({}).run(MoveCursor.make({ listId: $.model.listId, direction: 'next' })),
		PressedPreviousKey: ($) => $.evolve({}).run(MoveCursor.make({ listId: $.model.listId, direction: 'previous' })),
		PressedEnterKey: ($) => $.evolve({}).run(FindFocusedArtifact.make({ listId: $.model.listId })),
		PointerDownedArtifact: ($, { artifactId, index }) =>
			$.evolve({}).run(
				FocusArtifactRow.make({ listId: $.model.listId, artifactId, index, focusRightPane: false }),
			),
		PointerEnteredArtifact: ($, { artifactId, index }) =>
			$.evolve({}).run(
				FocusArtifactRow.make({ listId: $.model.listId, artifactId, index, focusRightPane: true }),
			),
		CompletedFindFocusedArtifact: ($, { artifactId }) =>
			artifactId === null
				? $.model
				: $.evolve({})
						.run(ClearArtifactListFocus.make({}))
						.emit(WiredArtifactsListEvents.RequestedOpenArtifact({ artifactId })),
	},
	subscriptions: ({ model }) => {
		// `enabled: selectedArtifactId === null`.
		const hotkeysEnabled = model.selectedArtifactId === null
		return [
			Subscription.make(
				'open-comment-rows',
				openCommentRowsStream().pipe(
					Stream.map((rows) => WiredArtifactsListMessage.ChangedOpenCommentRows({ rows })),
				),
			),
			Subscription.make(
				'selected-artifact',
				zustandStream(useArtifactViewerStore, (state) => state.selectedArtifactId).pipe(
					Stream.map((artifactId) => WiredArtifactsListMessage.ChangedSelectedArtifactId({ artifactId })),
				),
			),
			Subscription.make(
				'group-by-frontmatter-type',
				storedJsonStream(ARTIFACTS_GROUP_BY_TYPE_KEY).pipe(
					Stream.map((raw) =>
						WiredArtifactsListMessage.ChangedGroupByFrontmatterType({ grouped: groupedOf(raw) }),
					),
				),
			),
			hotkeysEnabled &&
				Subscription.make('hotkey-next', [model.listId], ([listId]) =>
					appHotkeyStream('j', hotkeyOptions(listId)).pipe(
						Stream.map(() => WiredArtifactsListMessage.PressedNextKey()),
					),
				),
			hotkeysEnabled &&
				Subscription.make('hotkey-previous', [model.listId], ([listId]) =>
					appHotkeyStream('k', hotkeyOptions(listId)).pipe(
						Stream.map(() => WiredArtifactsListMessage.PressedPreviousKey()),
					),
				),
			// The hook called `event.preventDefault()` itself, and only when the cursor sits on a row.
			hotkeysEnabled &&
				Subscription.make('hotkey-enter', [model.listId], ([listId]) =>
					appHotkeyStream('enter', {
						...hotkeyOptions(listId),
						preventDefault: () => focusedArtifactToOpen(listId) !== null,
					}).pipe(Stream.map(() => WiredArtifactsListMessage.PressedEnterKey())),
				),
		]
	},
	view: (h, model) => {
		const {
			artifacts,
			className,
			taskId,
			currentUserId,
			deletedArtifacts,
			segmentByReadWriteEdit,
			canDeleteAnyArtifact,
		} = h.props
		const structureKey = `${artifacts.map((artifact) => artifact.id).join('\u0000')}:${String(
			segmentByReadWriteEdit,
		)}:${String(model.groupByFrontmatterType)}`

		return h.div
			.class('contents')
			.attr('data-wired-artifacts-list', model.listId)
			.onMount(TrackArtifactList({ structureKey }))
			.children(
				ArtifactsListPure(h, {
					artifacts,
					focusCursor: 'artifact-list',
					onArtifactClick: (artifactId) => WiredArtifactsListMessage.ClickedArtifact({ artifactId }),
					onArtifactPointerDown: (artifactId, index) =>
						WiredArtifactsListMessage.PointerDownedArtifact({ artifactId, index }),
					onArtifactPointerEnter: (artifactId, index) =>
						WiredArtifactsListMessage.PointerEnteredArtifact({ artifactId, index }),
					class: className,
					segmentByReadWriteEdit,
					groupByFrontmatterType: model.groupByFrontmatterType,
					onGroupByFrontmatterTypeChange: (grouped) =>
						WiredArtifactsListMessage.ToggledGroupByFrontmatterType({ grouped }),
					commentCounts: artifactCommentCounts(model.commentRows, artifacts),
					footer:
						deletedArtifacts.length > 0
							? TrashDropdown(h, {
									key: 'trash',
									artifacts: deletedArtifacts,
									onArtifactClick: (artifactId) =>
										WiredArtifactsListMessage.ClickedDeletedArtifact({ artifactId }),
									parent: h.div.class('mt-2 flex items-center justify-end'),
								})
							: undefined,
					attachMenu: (artifact, button) => {
						const isOwner = artifact.resourceOwnerUserId === currentUserId
						const canDelete = isOwner || !!canDeleteAnyArtifact
						return ArtifactContextMenu(h, {
							key: artifact.id ?? artifact.path,
							props: {
								artifactId: artifact.id,
								taskId,
								fileName: artifact.path.split('/').pop() ?? '',
								filePath: artifact.path,
								canDelete,
							},
							slots: { children: button },
						})
					},
				}),
			)
	},
})
