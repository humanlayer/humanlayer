import type { ArtifactPresentationHandle } from '@humanlayer/ui/artifact-viewer-v2'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isRenderedArtifactFile } from '@humanlayer/ui/lib/file-types'
import { and, eq } from '@tanstack/db'
import { Effect, Stream } from 'effect'
import type { PanelImperativeHandle } from 'react-resizable-panels'

import { createArtifactActions } from '@/actions/artifacts'
import type { SidebarTab } from '@/components/sidebar-widget/sidebar-tabs'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream, readApi } from '@/effect-ui/query.ui'
import { createCurrentArtifactResolver } from '@/lib/current-artifact-resolver'
import { classifyDbArtifacts, extractOperationsByFilename, type SessionArtifact } from '@/utils/sidebar-transforms'

import { artifactDownloadUrlQueryOptions } from '../live-queries/artifact-download-url-query'
import { artifactContentStream } from '../live-queries/useArtifactContent.ui'
import { useArtifactViewerStore } from '../stores/artifactViewerStore'
import {
	getRightSidebarSizeForMode,
	isValidRightSidebarSizePercent,
	type RightSidebarMode,
	useRightSidebarSizeStore,
} from '../stores/rightSidebarSizeStore'
import type { SessionSidebarState } from './useSessionSidebarState'
import { sessionSidebarStateOf, setSessionSidebarTab, writeSessionSidebarState } from './useSessionSidebarState.ui'

// `useSessionArtifactPanel({ sessionId, taskId, workingDirectory, events, userId })` as Subscriptions, pure functions
// and Command bodies. The owner's Model holds what the hook read (all `opaque<...>()` unless primitive):
//   - `viewer: ArtifactViewerFields`                    Subscription.make('artifact-viewer', artifactViewerFieldsStream().pipe(...))
//   - `rightSidebarSize: RightSidebarSizeSnapshot`      Subscription.make('right-sidebar-size', rightSidebarSizeStream().pipe(...))
//   - `storedSidebar: SessionSidebarState | undefined`  `sessionSidebarStoredStateStream(sessionId)` (`./useSessionSidebarState.ui`)
//   - `selectedArtifact`                                `artifactContentStream(viewer.selectedArtifactId)` (`../live-queries/useArtifactContent.ui`)
//   - `selectedArtifactImageUrl: string | null`         `selectedArtifactImageUrlStream(viewer.selectedArtifactId)`
//   - `dbArtifacts: ReadonlyArray<SessionDbArtifact>`   `sessionDbArtifactsStream(taskId)`
//   - `pendingScrollCommentId: string | null`, `isApplyingStoredSidebarSize: boolean` (the hook's own state and ref)
//   - `presentationHandle: ArtifactPresentationHandle | null` and `sidebarPanel: SidebarPanel | null` (the hook's two refs:
//     the viewer and the resizable panel hand their handles to the owner)
// Two more Subscriptions only keep caches warm and emit nothing:
//   `taskArtifactsPrefetchStream(taskId)` (`../live-queries/useTaskArtifactsPrefetch.ui`) and
//   `artifactDownloadUrlsStream(taskId)` (`../live-queries/useArtifactDownloadUrls.ui`).
// `sessionArtifactPanelView(...)` is the hook's derived return values.
//
// The hook's `isApplyingStoredSidebarSizeRef` is the Model's `isApplyingStoredSidebarSize`: set it true in the `update`
// that issues a resize Command when `willResizeSidebar(panel, options)` holds (the flag must be up before the panel
// reports its new size), and false in the message the Command's result becomes (two frames later). Feed the panel's
// resize report to `onRightSidebarResize`.

export type SidebarPanel = Pick<PanelImperativeHandle, 'isCollapsed' | 'expand' | 'resize' | 'collapse'>

export interface ArtifactViewerFields {
	readonly selectedArtifactId: string | null
	readonly viewMode: 'rendered' | 'raw' | 'diff'
	readonly isFullscreen: boolean
	readonly isFullscreenModalOpen: boolean
}

export type RightSidebarSizeSnapshot = ReturnType<typeof useRightSidebarSizeStore.getState>

export type SessionDbArtifact = Parameters<typeof classifyDbArtifacts>[0][number]

// The fields of `useArtifactViewerStore()` the hook returned.
export const artifactViewerFieldsStream = (): Stream.Stream<ArtifactViewerFields> =>
	zustandStream(useArtifactViewerStore).pipe(
		Stream.map(
			({ selectedArtifactId, viewMode, isFullscreen, isFullscreenModalOpen }): ArtifactViewerFields => ({
				selectedArtifactId,
				viewMode,
				isFullscreen,
				isFullscreenModalOpen,
			}),
		),
		Stream.changesWith(
			(left, right) =>
				left.selectedArtifactId === right.selectedArtifactId &&
				left.viewMode === right.viewMode &&
				left.isFullscreen === right.isFullscreen &&
				left.isFullscreenModalOpen === right.isFullscreenModalOpen,
		),
	)

// `useRightSidebarSizeStore`: the store's state, read for `currentSizePercent` and `getSizeForMode`.
export const rightSidebarSizeStream = (): Stream.Stream<RightSidebarSizeSnapshot> =>
	zustandStream(useRightSidebarSizeStore)

// The pre-signed download URL of the selected artifact (S3-backed only), null otherwise.
export const selectedArtifactImageUrlStream = (selectedArtifactId: string | null): Stream.Stream<string | null> =>
	artifactContentStream(selectedArtifactId).pipe(
		Stream.map(({ artifact }) => artifact),
		Stream.changesWith(
			(left, right) =>
				left?.id === right?.id &&
				left?.storage_type === right?.storage_type &&
				left?.last_updated_at === right?.last_updated_at,
		),
		Stream.switchMap((artifact) =>
			apiQueryStream((api) => ({
				...artifactDownloadUrlQueryOptions(api.queryClient, artifact),
				enabled: !!selectedArtifactId && artifact?.storage_type === 's3',
				staleTime: 45 * 60 * 1000,
				retry: false,
			})),
		),
		Stream.map((query) => query.data?.downloadUrl ?? null),
	)

// The task's artifacts for the header dropdown (`dbArtifactsForDropdown`); empty while there is no task.
export const sessionDbArtifactsStream = (taskId: string | null | undefined): Stream.Stream<SessionDbArtifact[]> =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
		taskId
			? q
					.from({ artifacts: artifactsMetadataCollection })
					.where(({ artifacts }) => and(eq(artifacts.task_id, taskId), eq(artifacts.is_deleted, false)))
					.select(({ artifacts }) => ({
						id: artifacts.id,
						file_name: artifacts.file_name,
						task_slug: artifacts.task_slug,
						resource_owner_user_id: artifacts.resource_owner_user_id,
						share_key: artifacts.share_key,
						share_enabled: artifacts.share_enabled,
						storage_type: artifacts.storage_type,
						frontmatter: artifacts.frontmatter,
					}))
					.orderBy(({ artifacts }) => artifacts.last_updated_at, 'desc')
			: undefined,
	).pipe(Stream.map((read) => read.data ?? []))

// The hook's `sessionArtifacts` and `resolveCurrentArtifact`.
export const sessionArtifactsOf = (
	dbArtifacts: ReadonlyArray<SessionDbArtifact>,
	events: ConversationEvent[],
): SessionArtifact[] => {
	if (!dbArtifacts.length) {
		return []
	}
	return classifyDbArtifacts([...dbArtifacts], extractOperationsByFilename(events))
}

export const resolveCurrentArtifactOf = (
	sessionArtifacts: ReadonlyArray<SessionArtifact>,
	workingDirectory: string | null | undefined,
) =>
	createCurrentArtifactResolver({
		workingDirectory,
		artifacts: sessionArtifacts.filter(
			(artifact): artifact is SessionArtifact & { id: string } => artifact.id !== undefined,
		),
	})

// The hook's derived return values, from what the Model holds.
export const sessionArtifactPanelView = (input: {
	readonly storedSidebar: SessionSidebarState | undefined
	readonly rightSidebarSize: RightSidebarSizeSnapshot
	readonly viewMode: ArtifactViewerFields['viewMode']
	readonly selectedArtifact: { readonly file_name: string; readonly resource_owner_user_id: string } | null
	readonly userId: string | undefined
}) => {
	const { state: sidebarState, hasStoredState } = sessionSidebarStateOf(input.storedSidebar)
	const sidebarTab = sidebarState.currentTab
	const savedArtifactId = sidebarState.currentArtifactId
	const rightSidebarMode: RightSidebarMode = sidebarTab === 'artifacts' && savedArtifactId ? 'artifact' : 'normal'
	const currentPercent = input.rightSidebarSize.currentSizePercent
	const initialRightSidebarSizePercent =
		currentPercent === 0 ? 0 : getRightSidebarSizeForMode(input.rightSidebarSize, rightSidebarMode)
	const { selectedArtifact, userId } = input
	return {
		sidebarState,
		hasStoredSidebarState: hasStoredState,
		sidebarTab,
		savedArtifactId,
		rightSidebarMode,
		isSidebarCollapsed: currentPercent === 0,
		rightSidebarDefaultLayout: {
			main: 100 - initialRightSidebarSizePercent,
			sidebar: initialRightSidebarSizePercent,
		},
		effectiveViewMode: isRenderedArtifactFile(selectedArtifact?.file_name ?? '') ? input.viewMode : 'raw',
		isArtifactOwner: !!selectedArtifact && !!userId && selectedArtifact.resource_owner_user_id === userId,
	}
}

// The hook's `changeFullscreen`, `openFullscreen`, `closeFullscreen` and `toggleFullscreen` (`next` undefined toggles).
export const changeFullscreen = (
	presentationHandle: ArtifactPresentationHandle | null,
	next?: boolean,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const store = useArtifactViewerStore.getState()
		const target = next ?? !store.isFullscreen
		if (store.isFullscreen === target) {
			return
		}
		presentationHandle?.preparePresentationChange()
		if (target) {
			store.openFullscreen()
		} else {
			store.closeFullscreen()
		}
	})

// Whether `resizeRightSidebarToMode` will act: the hook's early returns.
export const willResizeSidebar = (panel: SidebarPanel | null, options?: { skipIfCollapsed?: boolean }): boolean =>
	panel !== null && !(options?.skipIfCollapsed && panel.isCollapsed())

// The hook's `resizeRightSidebarToMode`. Completes two frames after it started, as the hook cleared its flag.
export const resizeRightSidebarToMode = (
	panel: SidebarPanel | null,
	mode: RightSidebarMode,
	options?: { skipIfCollapsed?: boolean },
): Effect.Effect<void> =>
	Effect.suspend(() => {
		if (panel === null || !willResizeSidebar(panel, options)) {
			return Effect.void
		}
		const store = useRightSidebarSizeStore.getState()
		const size = store.getSizeForMode(mode)
		const applyResize = () => {
			if (panel.isCollapsed()) {
				panel.expand()
			}
			panel.resize(`${size}%`)
		}
		store.setCurrentSizeForMode(mode, size)
		applyResize()
		return Effect.callback<void>((resume) => {
			requestAnimationFrame(() => {
				applyResize()
				requestAnimationFrame(() => resume(Effect.void))
			})
		})
	})

// The hook's `handleRightSidebarResize`: the panel's report of its new size.
export const onRightSidebarResize = (input: {
	readonly isApplyingStoredSidebarSize: boolean
	readonly rightSidebarMode: RightSidebarMode
	readonly sizePercent: number
}): Effect.Effect<void> =>
	Effect.sync(() => {
		const { isApplyingStoredSidebarSize, rightSidebarMode, sizePercent } = input
		if (isApplyingStoredSidebarSize) {
			return
		}
		if (sizePercent !== 0 && !isValidRightSidebarSizePercent(sizePercent)) {
			return
		}
		useRightSidebarSizeStore.getState().setCurrentSizeForMode(rightSidebarMode, sizePercent)
	})

export const collapseSidebar = (
	sessionId: string,
	sidebarState: SessionSidebarState,
	panel: SidebarPanel | null,
): Effect.Effect<void> =>
	writeSessionSidebarState(sessionId, sidebarState).pipe(Effect.andThen(Effect.sync(() => panel?.collapse())))

export const expandSidebar = (panel: SidebarPanel | null, rightSidebarMode: RightSidebarMode): Effect.Effect<void> =>
	resizeRightSidebarToMode(panel, rightSidebarMode)

// The hook's `handleArtifactClick`: opens the artifact inline in the sidebar panel at the saved artifact width.
export const openArtifactInPanel = (input: {
	readonly sessionId: string
	readonly artifactId: string
	readonly panel: SidebarPanel | null
}): Effect.Effect<void> =>
	writeSessionSidebarState(input.sessionId, { currentTab: 'artifacts', currentArtifactId: input.artifactId }).pipe(
		Effect.andThen(
			Effect.sync(() => {
				useArtifactViewerStore.getState().setSelectedArtifactId(input.artifactId)
			}),
		),
		Effect.andThen(resizeRightSidebarToMode(input.panel, 'artifact')),
	)

// The hook's `handleArtifactPanelClose`: clears the selection and resizes the sidebar.
export const closeArtifactPanel = (input: {
	readonly sessionId: string
	readonly sidebarState: SessionSidebarState
	readonly panel: SidebarPanel | null
}): Effect.Effect<void> =>
	Effect.sync(() => {
		useArtifactViewerStore.getState().clearSelection()
	}).pipe(
		Effect.andThen(writeSessionSidebarState(input.sessionId, { ...input.sidebarState, currentArtifactId: null })),
		Effect.andThen(resizeRightSidebarToMode(input.panel, 'normal')),
	)

// The hook's `handleSidebarTabChange`.
export const changeSidebarTab = (input: {
	readonly sessionId: string
	readonly sidebarState: SessionSidebarState
	readonly nextTab: SidebarTab
	readonly panel: SidebarPanel | null
}): Effect.Effect<void> => {
	const nextMode: RightSidebarMode =
		input.sidebarState.currentArtifactId && input.nextTab === 'artifacts' ? 'artifact' : 'normal'
	return setSessionSidebarTab(input.sessionId, input.sidebarState, input.nextTab).pipe(
		Effect.andThen(resizeRightSidebarToMode(input.panel, nextMode, { skipIfCollapsed: true })),
	)
}

// The hook's `applyDeepLinkArtifact`, without `setPendingScrollCommentId` (set that Model field in the `update`).
export const applyDeepLinkArtifact = (input: {
	readonly sessionId: string
	readonly artifactId: string
	readonly fullscreen?: boolean
	readonly panel: SidebarPanel | null
	readonly presentationHandle: ArtifactPresentationHandle | null
}): Effect.Effect<void> =>
	openArtifactInPanel(input).pipe(
		Effect.andThen(input.fullscreen ? changeFullscreen(input.presentationHandle, true) : Effect.void),
	)

// The hook's `handleRestoreSelectedArtifact`.
export const restoreSelectedArtifact = (
	selectedArtifactId: string | null,
	selectedArtifact: { readonly is_deleted: boolean } | null,
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!selectedArtifactId || !selectedArtifact?.is_deleted) {
			return
		}
		const sync = readBridge(SyncBridge)
		const syncInternal = readBridge(SyncInternalBridge)
		if (sync === null || syncInternal === null) {
			throw new Error('useSessionArtifactPanel must be used within a SyncProvider')
		}
		createArtifactActions(
			sync.artifactsMetadataCollection,
			{ artifacts: readApi().client.artifacts },
			syncInternal.confirmTx.artifactsMetadata,
		).restoreArtifact({ artifactId: selectedArtifactId })
	})
