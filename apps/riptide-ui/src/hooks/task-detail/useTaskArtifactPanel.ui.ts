import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isPreviewableFile, isRenderedArtifactFile } from '@humanlayer/ui/lib/file-types'
import { Data, Effect, Stream } from 'effect'
import type { PanelImperativeHandle } from 'react-resizable-panels'

import { createArtifactActions } from '@/actions/artifacts'
import type { SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'
import { ApiBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { artifactDownloadUrlQueryOptions } from '@/hooks/live-queries/artifact-download-url-query'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import {
	getRightSidebarSizeForMode,
	isValidRightSidebarSizePercent,
	type RightSidebarMode,
	useRightSidebarSizeStore,
} from '@/hooks/stores/rightSidebarSizeStore'
import { TASK_DETAIL_SELECTED_ARTIFACT_KEY_PREFIX, TASK_DETAIL_SIDEBAR_TAB_KEY_PREFIX } from '@/lib/preferences'
import { getArtifactDocumentType } from '@/utils/artifact-document-type'

// `useTaskArtifactPanel({ taskId, userId, searchArtifactId, hasWorkflowGraph, editingSessionId })` as Streams, pure steps and
// Command bodies. The page that owns the task detail state declares one Subscription per source and keeps each value in its Model
// (`opaque<...>()` for the arrays and the selected artifact):
//
//   Subscription.make('artifacts', [taskId], ([taskId]) => taskArtifactsStream(taskId).pipe(Stream.map(toMessage)))              // useTaskArtifacts.ui
//   Subscription.make('deletedArtifacts', [taskId], ([taskId]) => deletedTaskArtifactsStream(taskId).pipe(...))                  // useTaskArtifacts.ui
//   Subscription.make('artifactsPrefetch', [taskId], ([taskId]) => taskArtifactsPrefetchStream(taskId))                          // useTaskArtifactsPrefetch.ui
//   Subscription.make('artifactDownloadUrls', [taskId], ([taskId]) => artifactDownloadUrlsStream(taskId))                        // useArtifactDownloadUrls.ui
//   Subscription.make('selectedArtifact', [selectedArtifactId], ([id]) => artifactContentStream(id).pipe(...))                   // useArtifactContent.ui
//   Subscription.make('sidebarTab', [taskId], ([taskId]) => storedSidebarTabStream(taskId).pipe(...))
//   Subscription.make('savedArtifactId', [taskId], ([taskId]) => storedSavedArtifactIdStream(taskId).pipe(...))
//   Subscription.make('artifactViewer', artifactViewerStream.pipe(...))
//   Subscription.make('rightSidebarSizes', rightSidebarSizesStream.pipe(...))
//   Subscription.make('selectedArtifactImageUrl', [selectedArtifactId, artifactId, lastUpdatedAt, storageType], (deps) =>
//     selectedArtifactImageUrlStream({ ... }).pipe(...))
//   Subscription.make('artifactPanelHotkeys', [editingSessionId, selectedArtifactId, selectedArtifactDeleted], (deps) =>
//     artifactPanelHotkeyStream({ ... }).pipe(...))
// The reads the hook derived with `useMemo` are `sidebarArtifactsOf`, `sidebarTabOf`, `rightSidebarModeOf`,
// `rightSidebarLayoutOf`, `isArtifactOwnerOf` and `effectiveViewModeOf`; call them in `view`. `hasUserChosenSidebarTab` and
// `pendingScrollCommentId` are plain Model fields: set the first when the tab change message arrives (`changeSidebarTab` is
// its effect) and the second in the update that runs `applyDeepLinkArtifact`.
// The deep-link applier (`DeepLinkArtifactApplier` + `useMountEffect`) runs `applyDeepLinkArtifact` and
// `seedArtifactSelection` from a Mount.

// useLocalStorage (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this.
export const readStoredString = (key: string): string | null => {
	const raw = window.localStorage.getItem(key)
	if (raw === null) {
		return null
	}
	const parsed: unknown = JSON.parse(raw)
	return typeof parsed === 'string' ? parsed : null
}

// Like the hook's setter, `null` removes the key.
const writeStoredString = (key: string, value: string | null) => {
	try {
		if (value === null) {
			window.localStorage.removeItem(key)
			window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }))
			return
		}
		const stringified = JSON.stringify(value)
		window.localStorage.setItem(key, stringified)
		window.dispatchEvent(new StorageEvent('storage', { key, newValue: stringified }))
	} catch (error) {
		console.warn(error)
	}
}

const storeDefaultOnce = (key: string) => {
	if (window.localStorage.getItem(key) === null) {
		try {
			window.localStorage.setItem(key, JSON.stringify(null))
			window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'null' }))
		} catch (error) {
			console.warn(error)
		}
	}
}

// Like the hook, it stores its `null` default when nothing is stored yet.
const storedStringStream = (key: string): Stream.Stream<string | null> =>
	Stream.unwrap(
		Effect.sync(() => {
			storeDefaultOnce(key)
			return storeStream({
				subscribe: (changed) => {
					window.addEventListener('storage', changed)
					return () => window.removeEventListener('storage', changed)
				},
				read: () => readStoredString(key),
			})
		}),
	)

export const sidebarTabKey = (taskId: string) => `${TASK_DETAIL_SIDEBAR_TAB_KEY_PREFIX}${taskId}`
export const savedArtifactKey = (taskId: string) => `${TASK_DETAIL_SELECTED_ARTIFACT_KEY_PREFIX}${taskId}`

// The tab the user chose for this task; `null` until they choose one.
export const storedSidebarTabStream = (taskId: string): Stream.Stream<SidebarTab | null> =>
	// SAFETY: only `setStoredSidebarTab` writes this key, with a SidebarTab.
	storedStringStream(sidebarTabKey(taskId)) as Stream.Stream<SidebarTab | null>

// The task's persisted artifact selection.
export const storedSavedArtifactIdStream = (taskId: string): Stream.Stream<string | null> =>
	storedStringStream(savedArtifactKey(taskId))

const setStoredSidebarTab = (taskId: string, tab: SidebarTab) => {
	writeStoredString(sidebarTabKey(taskId), tab)
}

const setSavedArtifactId = (taskId: string, artifactId: string | null) => {
	writeStoredString(savedArtifactKey(taskId), artifactId)
}

const shallowEqual = <T extends object>(a: T, b: T): boolean => {
	const keys = Object.keys(a)
	return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key as keyof T], b[key as keyof T]))
}

// The slice of the shared viewer store the hook read.
export const artifactViewerStream = zustandStream(useArtifactViewerStore, (s) => ({
	selectedArtifactId: s.selectedArtifactId,
	viewMode: s.viewMode,
	isFullscreen: s.isFullscreen,
	isFullscreenModalOpen: s.isFullscreenModalOpen,
})).pipe(Stream.changesWith(shallowEqual))

// What the hook read of the right sidebar size store: `rightSidebarLayoutOf` takes it.
export interface RightSidebarSizes {
	readonly currentSizePercent: number
	readonly normalSizePercent: number
	readonly artifactSizePercent: number
}

export const rightSidebarSizesStream: Stream.Stream<RightSidebarSizes> = zustandStream(
	useRightSidebarSizeStore,
	(s) => ({
		currentSizePercent: s.currentSizePercent,
		normalSizePercent: s.normalSizePercent,
		artifactSizePercent: s.artifactSizePercent,
	}),
).pipe(Stream.changesWith(shallowEqual))

// S3 artifact image URL for the fullscreen panel: `useQuery(artifactDownloadUrlQueryOptions(api, selectedArtifact), ...)`'s
// `downloadUrl`, or null. `artifactId`, `lastUpdatedAt` (`last_updated_at.toString()`) and `storageType` are the selected
// artifact's, null while it has not loaded.
export const selectedArtifactImageUrlStream = (input: {
	readonly selectedArtifactId: string | null
	readonly artifactId: string | null
	readonly lastUpdatedAt: string | null
	readonly storageType: string | null
}): Stream.Stream<string | null> =>
	apiQueryStream((api) => ({
		...artifactDownloadUrlQueryOptions(
			api.queryClient,
			input.artifactId !== null && input.lastUpdatedAt !== null
				? { id: input.artifactId, last_updated_at: BigInt(input.lastUpdatedAt) }
				: undefined,
		),
		enabled: !!input.selectedArtifactId && input.storageType === 's3',
		staleTime: 45 * 60 * 1000,
		retry: false,
	})).pipe(Stream.map((query) => query.data?.downloadUrl ?? null))

// Convert TaskArtifact[] to SessionArtifact[] for SidebarWidget.
// Since task-level artifacts have no per-session event classification,
// we classify all as 'unreferenced' — the flat list display (segmentByReadWriteEdit=false)
// hides category headers so the category value doesn't matter visually.
export const sidebarArtifactsOf = (artifacts: readonly TaskArtifact[]) =>
	artifacts.map((a) => ({
		id: a.id,
		path: a.task_slug ? `.humanlayer/tasks/${a.task_slug}/${a.file_name}` : a.file_name,
		categories: ['unreferenced' as const],
		resourceOwnerUserId: a.resource_owner_user_id,
		shareKey: a.share_key,
		shareEnabled: a.share_enabled,
		storageType: null,
		frontmatterType: getArtifactDocumentType(a.frontmatter),
	}))

// Effective tab: honor an explicit user choice, otherwise default to graph
// when a workflow graph exists, then artifacts when artifacts exist.
export const sidebarTabOf = (input: {
	readonly storedSidebarTab: SidebarTab | null
	readonly hasWorkflowGraph: boolean
	readonly sidebarArtifactCount: number
}): SidebarTab => {
	if (input.storedSidebarTab !== null) {
		return input.storedSidebarTab
	}
	if (input.hasWorkflowGraph) {
		return 'graph'
	}
	return input.sidebarArtifactCount > 0 ? 'artifacts' : 'auto-advance'
}

export const rightSidebarModeOf = (selectedArtifactId: string | null, sidebarTab: SidebarTab): RightSidebarMode =>
	selectedArtifactId && sidebarTab === 'artifacts' ? 'artifact' : 'normal'

// `isSidebarCollapsed` and the panel group's default layout.
export const rightSidebarLayoutOf = (input: {
	readonly sizes: RightSidebarSizes
	readonly savedArtifactId: string | null
}) => {
	const initialMode: RightSidebarMode = input.savedArtifactId ? 'artifact' : 'normal'
	const initialRightSidebarSizePercent =
		input.sizes.currentSizePercent === 0 ? 0 : getRightSidebarSizeForMode(input.sizes, initialMode)
	return {
		isSidebarCollapsed: input.sizes.currentSizePercent === 0,
		rightSidebarDefaultLayout: {
			main: 100 - initialRightSidebarSizePercent,
			sidebar: initialRightSidebarSizePercent,
		},
	}
}

export const isArtifactOwnerOf = (
	selectedArtifact: { readonly resource_owner_user_id: string } | null | undefined,
	userId: string | undefined,
): boolean => !!selectedArtifact && !!userId && selectedArtifact.resource_owner_user_id === userId

// Clamp view mode to what's valid for the current file type.
export const effectiveViewModeOf = (
	selectedArtifactFileName: string | null | undefined,
	viewMode: 'rendered' | 'raw' | 'diff',
) => (isRenderedArtifactFile(selectedArtifactFileName ?? '') ? viewMode : 'raw')

// The hook's sidebar panel ref and the guard flag it kept beside it. The page makes one in `init` with the panel's handle
// (`getPanel` reads the ref the layout filled) and keeps it in its Model (`opaque<RightSidebarController>()`).
export interface RightSidebarController {
	// `resizeRightSidebarToMode`.
	readonly resizeToMode: (mode: RightSidebarMode, options?: { readonly skipIfCollapsed?: boolean }) => void
	// `handleRightSidebarResize`: `mode` is the page's current `rightSidebarMode`.
	readonly handleResize: (sizePercent: number, mode: RightSidebarMode) => void
	// `collapseSidebar`.
	readonly collapse: () => void
	// `expandSidebar`: `mode` is the page's current `rightSidebarMode`.
	readonly expand: (mode: RightSidebarMode) => void
}

export const createRightSidebarController = (getPanel: () => PanelImperativeHandle | null): RightSidebarController => {
	let isApplyingStoredSidebarSize = false

	const resizeToMode = (mode: RightSidebarMode, options?: { readonly skipIfCollapsed?: boolean }) => {
		const panel = getPanel()
		if (!panel) {
			return
		}
		if (options?.skipIfCollapsed && panel.isCollapsed()) {
			return
		}
		const size = useRightSidebarSizeStore.getState().getSizeForMode(mode)

		const applyResize = () => {
			const currentPanel = getPanel()
			if (!currentPanel) {
				return
			}
			if (currentPanel.isCollapsed()) {
				currentPanel.expand()
			}
			currentPanel.resize(`${size}%`)
		}

		isApplyingStoredSidebarSize = true
		useRightSidebarSizeStore.getState().setCurrentSizeForMode(mode, size)
		applyResize()
		requestAnimationFrame(() => {
			applyResize()
			requestAnimationFrame(() => {
				isApplyingStoredSidebarSize = false
			})
		})
	}

	return {
		resizeToMode,
		handleResize: (sizePercent, mode) => {
			if (isApplyingStoredSidebarSize) {
				return
			}
			if (sizePercent !== 0 && !isValidRightSidebarSizePercent(sizePercent)) {
				return
			}
			useRightSidebarSizeStore.getState().setCurrentSizeForMode(mode, sizePercent)
		},
		collapse: () => {
			getPanel()?.collapse()
		},
		expand: (mode) => resizeToMode(mode),
	}
}

// Seed in-memory artifact selection from the persistent per-task value on mount.
// Subsequent task→task navigations do not re-seed; the derived
// selectedArtifactId becomes null on a different taskId.
// A Command body (or Mount) run once on mount, with the task's persisted selection as the Model holds it.
export const seedArtifactSelection = (input: {
	readonly taskId: string
	readonly searchArtifactId: string | undefined
	readonly savedArtifactId: string | null
}): Effect.Effect<void> =>
	Effect.sync(() => {
		if (input.searchArtifactId) {
			return
		}
		if (input.savedArtifactId) {
			setStoredSidebarTab(input.taskId, 'artifacts')
			useArtifactViewerStore.getState().setSelectedArtifactId(input.savedArtifactId, { claimFocus: false })
		}
	})

// `handleArtifactClick`: select artifact, switch to artifacts tab, and expand sidebar to the saved artifact width.
export const selectArtifact = (input: {
	readonly taskId: string
	readonly artifactId: string
	readonly sidebar: RightSidebarController
}): Effect.Effect<void> =>
	Effect.sync(() => {
		setStoredSidebarTab(input.taskId, 'artifacts')
		useArtifactViewerStore.getState().setSelectedArtifactId(input.artifactId)
		setSavedArtifactId(input.taskId, input.artifactId)
		input.sidebar.resizeToMode('artifact')
	})

// `handleArtifactPanelClose`: clears selection and restores sidebar width.
export const closeArtifactPanel = (input: {
	readonly taskId: string
	readonly sidebar: RightSidebarController
}): Effect.Effect<void> =>
	Effect.sync(() => {
		useArtifactViewerStore.getState().clearSelection()
		setSavedArtifactId(input.taskId, null)
		input.sidebar.resizeToMode('normal')
	})

// `handleSidebarTabChange`: the page sets `hasUserChosenSidebarTab` to true in the update that runs this.
export const changeSidebarTab = (input: {
	readonly taskId: string
	readonly nextTab: SidebarTab
	readonly selectedArtifactId: string | null
	readonly sidebar: RightSidebarController
}): Effect.Effect<void> =>
	Effect.sync(() => {
		setStoredSidebarTab(input.taskId, input.nextTab)
		const nextMode: RightSidebarMode =
			input.selectedArtifactId && input.nextTab === 'artifacts' ? 'artifact' : 'normal'
		input.sidebar.resizeToMode(nextMode, { skipIfCollapsed: true })
	})

// `handleWorkspaceFocus` (summary-card root click): switch to the workspace tab, un-collapse the sidebar,
// and restore the normal (non-artifact) width.
export const focusWorkspace = (input: {
	readonly taskId: string
	readonly sidebar: RightSidebarController
}): Effect.Effect<void> =>
	Effect.sync(() => {
		setStoredSidebarTab(input.taskId, 'workspace')
		input.sidebar.resizeToMode('normal')
	})

// `applyDeepLinkArtifact`: open the artifact sidebar from the search params. The page also sets `pendingScrollCommentId` to
// `commentId` when there is one, in the update that runs this.
// `fullscreen` opens the fullscreen overlay panel directly on load, unconditionally (unlike the `f` hotkey's previewable-modal
// split): the artifact content has not loaded yet at apply time, and the overlay panel renders every artifact type.
// Open-only on purpose: after the applier consumes `fullscreen` from the URL it remounts (its key includes the flag) and
// re-applies without it, so closing here would undo the open the deep link requested.
export const applyDeepLinkArtifact = (input: {
	readonly taskId: string
	readonly artifactId: string
	readonly fullscreen?: boolean | undefined
	readonly sidebar: RightSidebarController
}): Effect.Effect<void> =>
	selectArtifact(input).pipe(
		Effect.andThen(
			Effect.sync(() => {
				if (input.fullscreen) {
					useArtifactViewerStore.getState().openFullscreen()
				}
			}),
		),
	)

// `handleFullscreen` (the `f` hotkey). Previewable artifacts (image / HTML / PDF) open the content-only modal;
// markdown/text/code keep the existing comment-gutter overlay.
export const toggleArtifactFullscreen = (
	selectedArtifact: { readonly file_name: string | null } | null | undefined,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const viewer = useArtifactViewerStore.getState()
		if (selectedArtifact && isPreviewableFile(selectedArtifact.file_name ?? '')) {
			viewer.openFullscreenModal()
		} else {
			viewer.toggleFullscreen()
		}
	})

// `restoreArtifact` of the hook's artifact actions: restores the deleted artifact open in the panel.
export const restoreDeletedArtifact = (artifactId: string): Effect.Effect<void> =>
	Effect.suspend(() => {
		const sync = readBridge(SyncBridge)
		const syncInternal = readBridge(SyncInternalBridge)
		if (sync === null || syncInternal === null) {
			return Effect.die(new Error('useSync must be used within a SyncProvider'))
		}
		const actions = createArtifactActions(
			sync.artifactsMetadataCollection,
			{ artifacts: readBridge(ApiBridge).client.artifacts },
			syncInternal.confirmTx.artifactsMetadata,
		)
		return Effect.sync(() => {
			actions.restoreArtifact({ artifactId })
		})
	})

export type ArtifactPanelHotkeyPress = Data.TaggedEnum<{
	// `f`: run `toggleArtifactFullscreen(selectedArtifact)`.
	Fullscreen: {}
	// `e`: run `restoreDeletedArtifact(selectedArtifactId)`.
	RestoreArtifact: {}
}>

export const ArtifactPanelHotkeyPress = Data.taggedEnum<ArtifactPanelHotkeyPress>()

// The hook's two `useAppHotkeys`, each declared only while it was `enabled`. Key the Subscription on every primitive in the input.
export const artifactPanelHotkeyStream = (input: {
	readonly editingSessionId: string | null
	readonly selectedArtifactId: string | null
	readonly selectedArtifactDeleted: boolean
}): Stream.Stream<ArtifactPanelHotkeyPress> => {
	const presses: Stream.Stream<ArtifactPanelHotkeyPress>[] = []
	if (input.editingSessionId === null && !!input.selectedArtifactId) {
		presses.push(
			appHotkeyStream('f', {
				// Include the panel review scope: the V2 viewer's target boundary shadows the
				// panel/page scopes whenever a block is hover- or keyboard-focused (the
				// instant-verdict target). Without the review scope here, `f` would fall
				// silent almost any time the pointer sits over the document.
				scopes: [
					HOTKEY_SCOPES.TASK_DETAIL,
					HOTKEY_SCOPES.ARTIFACT_PANEL,
					HOTKEY_SCOPES.ARTIFACT_V2_PANEL_REVIEW,
				],
				preventDefault: true,
				enableOnFormTags: false,
			}).pipe(Stream.map(() => ArtifactPanelHotkeyPress.Fullscreen())),
		)
	}
	if (!!input.selectedArtifactId && input.selectedArtifactDeleted && input.editingSessionId === null) {
		presses.push(
			appHotkeyStream('e', {
				scopes: [HOTKEY_SCOPES.TASK_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL],
				area: 'RIGHT_PANE',
			}).pipe(Stream.map(() => ArtifactPanelHotkeyPress.RestoreArtifact())),
		)
	}
	return Stream.mergeAll(presses, { concurrency: 'unbounded' })
}
