import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Editor } from '@humanlayer/ui/artifact-viewer-v2'
import { ArtifactFullscreenModal } from '@humanlayer/ui/components/artifact-fullscreen-modal.ui'
import { ArtifactSearchBar } from '@humanlayer/ui/components/artifact-search-bar.ui'
import { isArtifactSearchEnabled, type ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { ArtifactViewer as UIArtifactViewer } from '@humanlayer/ui/components/artifact-viewer.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { createJsonArtifactSearchHandle } from '@humanlayer/ui/components/json-artifact/json-artifact-view.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { getArtifactViewModeAfterArtifactChange } from '@humanlayer/ui/lib/artifact-view-mode-preference'
import {
	getArtifactRendererKind,
	isJsonlFile,
	isMarkdownFile,
	isPreviewableFile,
	isRenderedArtifactFile,
	isStructuredArtifactFile,
} from '@humanlayer/ui/lib/file-types'
import { cn } from '@humanlayer/ui/lib/utils'
import { ArtifactSearch } from '@humanlayer/ui/markdown-viewer/useArtifactSearch.ui'
import { Effect, Schema, Stream } from 'effect'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { apiQueryStream, mutate, readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

import { WiredArtifactViewer, WiredArtifactViewerEvents } from './WiredArtifactViewer.ui'

// The port of `ArtifactViewer`, the artifact detail page's content: a deleted banner, the viewer (`WiredArtifactViewer` when the
// artifact has a task and an owner, else the plain `ArtifactViewer`), the artifact hotkeys, the search and the fullscreen preview.
//
//   ArtifactViewer(h, { props: { artifactId, artifact: { task_id, resource_owner_user_id, file_name, content, storage_type, is_deleted } } })
//
// Deviations: React drew the fullscreen modal as the viewer's sibling; a component is one node, so it is drawn as the last child of
// the viewer's element (a top-layer dialog adds nothing to the layout). `containerRef` and `editorRef` are the Model's
// `container` and `editor`; the search's structured handle is made in the view, as riptide-ui's panels do.

const ViewableArtifact = Schema.Struct({
	task_id: Schema.NullOr(Schema.String),
	resource_owner_user_id: Schema.String,
	file_name: Schema.String,
	content: Schema.String,
	storage_type: Schema.NullOr(Schema.String),
	is_deleted: Schema.Boolean,
})

export const ArtifactViewerProps = Schema.Struct({
	artifactId: Schema.String,
	artifact: ViewableArtifact,
})
type Props = typeof ArtifactViewerProps.Type

const ArtifactViewerMessage = UiSchema.TaggedEnum({
	ChangedForceLegacyViewer: { forceLegacyViewer: Schema.Boolean },
	ChangedDownloadUrl: { url: Schema.NullOr(Schema.String) },
	ChangedArtifact: { artifactId: Schema.String },
	CapturedContainer: { container: opaque<HTMLElement>() },
	CreatedEditor: { editor: opaque<Editor>() },
	PickedView: { view: opaque<ArtifactViewMode>() },
	PickedLegacyView: { view: opaque<ArtifactViewMode>() },
	ClickedSearchToggle: {},
	ClosedSearch: {},
	ClickedRestore: {},
	FinishedRestore: {},
	OpenedFullscreen: {},
	ClosedFullscreen: {},
	PressedRestore: {},
	PressedEscape: {},
	PressedFullscreen: {},
	PressedScrollDown: {},
	PressedScrollUp: {},
	PressedScrollTop: {},
	PressedScrollBottom: {},
})
const Msg = ArtifactViewerMessage
type Message = typeof ArtifactViewerMessage.Type

const ArtifactViewerModel = Schema.Struct({
	forceLegacyViewer: Schema.Boolean,
	downloadUrl: Schema.NullOr(Schema.String),
	// `useState`'s `viewState`: the artifact the view mode was last set for.
	viewState: Schema.Struct({ artifactId: Schema.String, view: opaque<ArtifactViewMode>() }),
	container: Schema.NullOr(opaque<HTMLElement>()),
	editor: Schema.NullOr(opaque<Editor>()),
	searchOpen: Schema.Boolean,
	isRestoring: Schema.Boolean,
	isFullscreenModalOpen: Schema.Boolean,
})
type Model = typeof ArtifactViewerModel.Type

const CaptureContainer = Mount.make('cloud/artifact-viewer/CaptureContainer', {}, (node: HTMLDivElement) =>
	Effect.succeed(node),
)

// `restoreMutation.mutate()`: errors were not handled by the component.
const RestoreArtifact = Command.make(
	'cloud/artifact-viewer/RestoreArtifact',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) =>
		Effect.suspend(() => {
			const { client } = readApi()
			return mutate(
				{ mutationFn: () => client.artifacts.updateDeletionStatus({ artifactId, isDeleted: false }) },
				undefined,
			)
		}).pipe(
			Effect.match({
				onSuccess: (): Message => Msg.FinishedRestore(),
				onFailure: (): Message => Msg.FinishedRestore(),
			}),
		),
)

// The Escape hotkey: back to the task's artifacts, or to the task list.
const CloseArtifact = Command.make(
	'cloud/artifact-viewer/CloseArtifact',
	{ args: { taskId: Schema.NullOr(Schema.String) } },
	({ taskId }) =>
		(taskId === null
			? navigate({ to: '/tasks' })
			: navigate({ to: '/tasks/$taskId/artifacts', params: { taskId } })
		).pipe(Effect.as(Component.noop)),
)

// `getScrollContainer()` and what each scroll hotkey did to it.
const ScrollArtifact = Command.make(
	'cloud/artifact-viewer/ScrollArtifact',
	{
		args: {
			container: Schema.NullOr(opaque<HTMLElement>()),
			direction: Schema.Literals(['down', 'up', 'top', 'bottom']),
		},
	},
	({ container, direction }) =>
		Effect.sync(() => {
			const scroller = container?.closest<HTMLElement>('.overflow-auto') ?? null
			if (direction === 'down') {
				scroller?.scrollBy({ top: 100 })
			}
			if (direction === 'up') {
				scroller?.scrollBy({ top: -100 })
			}
			if (direction === 'top') {
				scroller?.scrollTo({ top: 0 })
			}
			if (direction === 'bottom') {
				scroller?.scrollTo({ top: scroller.scrollHeight })
			}
			return Component.noop
		}),
)

const forceLegacyViewerOf = (artifactId: string) =>
	!!useArtifactViewerStore.getState().forceLegacyViewerByArtifactId[artifactId]

// The view mode React derived while rendering: a changed artifact leaves the diff view.
const viewOf = (props: Props, model: Model): ArtifactViewMode =>
	model.viewState.artifactId === props.artifactId
		? model.viewState.view
		: getArtifactViewModeAfterArtifactChange({
				previousArtifactId: model.viewState.artifactId,
				nextArtifactId: props.artifactId,
				viewMode: model.viewState.view,
			})

const deriveOf = (props: Props, model: Model) => {
	const { artifact } = props
	const view = viewOf(props, model)
	const derivedView = isRenderedArtifactFile(artifact.file_name) ? view : 'raw'
	const downloadUrl = model.downloadUrl
	return {
		derivedView,
		downloadUrl,
		isPreviewable: isPreviewableFile(artifact.file_name ?? ''),
		searchEnabled:
			derivedView !== 'diff' &&
			isArtifactSearchEnabled(artifact.file_name ?? undefined, artifact.storage_type ?? undefined),
		// When Artifact Viewer V2 owns this markdown artifact, j/k move its keyboard cursor: release the keys to V2.
		v2Active:
			!model.forceLegacyViewer &&
			isMarkdownFile(artifact.file_name) &&
			!!artifact.task_id &&
			!!artifact.resource_owner_user_id,
	}
}

const scopeOptions = { scopes: [HOTKEY_SCOPES.ARTIFACT_DETAIL] }

const viewerMessageOf = (event: typeof WiredArtifactViewerEvents.Type): Message | undefined =>
	WiredArtifactViewerEvents.match(event, {
		RequestedViewMode: ({ mode }): Message | undefined => Msg.PickedView({ view: mode }),
		RequestedSearchToggle: (): Message | undefined => Msg.ClickedSearchToggle(),
		RequestedExpand: (): Message | undefined => undefined,
		RequestedCollapse: (): Message | undefined => undefined,
		RequestedClose: (): Message | undefined => undefined,
		RequestedFullscreen: (): Message | undefined => Msg.OpenedFullscreen(),
		CreatedEditor: ({ editor }): Message | undefined => Msg.CreatedEditor({ editor }),
	})

export const ArtifactViewer = Html.component({
	name: 'CloudArtifactViewer',
	props: ArtifactViewerProps,
	model: ArtifactViewerModel,
	message: ArtifactViewerMessage,
	restore: false,
}).make({
	init: ({ props }) => ({
		forceLegacyViewer: forceLegacyViewerOf(props.artifactId),
		downloadUrl: null,
		viewState: { artifactId: props.artifactId, view: 'rendered' },
		container: null,
		editor: null,
		searchOpen: false,
		isRestoring: false,
		isFullscreenModalOpen: false,
	}),
	update: {
		ChangedForceLegacyViewer: ($, { forceLegacyViewer }) => $.evolve({ forceLegacyViewer }),
		ChangedDownloadUrl: ($, { url }) => $.evolve({ downloadUrl: url }),
		// `setViewState` during render: remember the mode the new artifact opens in.
		ChangedArtifact: ($, { artifactId }) =>
			$.model.viewState.artifactId === artifactId
				? $.model
				: $.evolve({ viewState: { artifactId, view: viewOf($.props, $.model) } }),
		CapturedContainer: ($, { container }) => $.evolve({ container }),
		CreatedEditor: ($, { editor }) => $.evolve({ editor }),
		PickedView: ($, { view }) => $.evolve({ viewState: { artifactId: $.props.artifactId, view } }),
		PickedLegacyView: ($, { view }) =>
			view === 'diff' ? $.model : $.evolve({ viewState: { artifactId: $.props.artifactId, view } }),
		ClickedSearchToggle: ($) => $.evolve({ searchOpen: (open) => !open }),
		ClosedSearch: ($) => $.evolve({ searchOpen: false }),
		ClickedRestore: ($) =>
			$.evolve({ isRestoring: true }).run(RestoreArtifact.make({ artifactId: $.props.artifactId })),
		PressedRestore: ($) =>
			$.props.artifact.is_deleted && !$.model.isRestoring
				? $.evolve({ isRestoring: true }).run(RestoreArtifact.make({ artifactId: $.props.artifactId }))
				: $.model,
		FinishedRestore: ($) => $.evolve({ isRestoring: false }),
		OpenedFullscreen: ($) => $.evolve({ isFullscreenModalOpen: true }),
		ClosedFullscreen: ($) => $.evolve({ isFullscreenModalOpen: false }),
		PressedEscape: ($) => $.evolve({}).run(CloseArtifact.make({ taskId: $.props.artifact.task_id })),
		PressedFullscreen: ($) => $.evolve({ isFullscreenModalOpen: true }),
		PressedScrollDown: ($) =>
			$.evolve({}).run(ScrollArtifact.make({ container: $.model.container, direction: 'down' })),
		PressedScrollUp: ($) =>
			$.evolve({}).run(ScrollArtifact.make({ container: $.model.container, direction: 'up' })),
		PressedScrollTop: ($) =>
			$.evolve({}).run(ScrollArtifact.make({ container: $.model.container, direction: 'top' })),
		PressedScrollBottom: ($) =>
			$.evolve({}).run(ScrollArtifact.make({ container: $.model.container, direction: 'bottom' })),
	},
	subscriptions: ({ props, model }) => {
		const derived = deriveOf(props, model)
		const press = (message: Message) => Stream.map(() => message)
		const releasedToV2 = !derived.v2Active
		return [
			// `<HotkeyScopeBoundary scope={ARTIFACT_DETAIL} componentName="ArtifactDetailContent">`.
			Subscription.make(
				'hotkey-scope',
				hotkeyScopeStream({ scope: HOTKEY_SCOPES.ARTIFACT_DETAIL, componentName: 'ArtifactDetailContent' }),
			),
			// The fullscreen modal's boundary.
			model.isFullscreenModalOpen &&
				!!derived.downloadUrl &&
				Subscription.make(
					'hotkey-scope-fullscreen',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
						rootScopeDisabled: true,
						componentName: 'ArtifactFullscreenModal',
					}),
				),
			Subscription.make('artifact', [props.artifactId], ([artifactId]) =>
				Stream.make(Msg.ChangedArtifact({ artifactId })),
			),
			Subscription.make('force-legacy-viewer', [props.artifactId], ([artifactId]) =>
				zustandStream(
					useArtifactViewerStore,
					(state) => !!state.forceLegacyViewerByArtifactId[artifactId],
				).pipe(Stream.map((forceLegacyViewer) => Msg.ChangedForceLegacyViewer({ forceLegacyViewer }))),
			),
			// `useQuery(api.uploads.downloadUrl.queryOptions(...))`.
			Subscription.make(
				'download-url',
				[props.artifactId, props.artifact.storage_type ?? null],
				([artifactId, storageType]) =>
					apiQueryStream(({ queryClient }) => ({
						...queryClient.uploads.downloadUrl.queryOptions({ input: { artifactId } }),
						enabled: storageType === 's3',
						staleTime: 45 * 60 * 1000,
						retry: false,
					})).pipe(Stream.map((query) => Msg.ChangedDownloadUrl({ url: query.data?.downloadUrl ?? null }))),
			),
			Subscription.make('hotkey-e', hotkeyStream('e', scopeOptions).pipe(press(Msg.PressedRestore()))),
			Subscription.make('hotkey-escape', hotkeyStream('Escape', scopeOptions).pipe(press(Msg.PressedEscape()))),
			derived.isPreviewable &&
				!!derived.downloadUrl &&
				Subscription.make(
					'hotkey-f',
					hotkeyStream('f', { ...scopeOptions, preventDefault: true }).pipe(press(Msg.PressedFullscreen())),
				),
			releasedToV2 &&
				Subscription.make('hotkey-j', hotkeyStream('j', scopeOptions).pipe(press(Msg.PressedScrollDown()))),
			releasedToV2 &&
				Subscription.make('hotkey-k', hotkeyStream('k', scopeOptions).pipe(press(Msg.PressedScrollUp()))),
			releasedToV2 &&
				Subscription.make(
					'hotkey-g-g',
					hotkeyStream('g>g', { ...scopeOptions, preventDefault: true }).pipe(press(Msg.PressedScrollTop())),
				),
			releasedToV2 &&
				Subscription.make(
					'hotkey-shift-g',
					hotkeyStream('shift+g', scopeOptions).pipe(press(Msg.PressedScrollBottom())),
				),
		]
	},
	view: (h, model) => {
		const { artifactId, artifact } = h.props
		const derived = deriveOf(h.props, model)
		const { derivedView, downloadUrl } = derived
		const rendererKind = getArtifactRendererKind(artifact.file_name, derivedView === 'diff' ? 'raw' : derivedView)
		const hasStructuredSearch = rendererKind === 'json-tree' && isStructuredArtifactFile(artifact.file_name)

		return ArtifactSearch(h, {
			key: 'search',
			props: {
				open: model.searchOpen,
				content: artifact.content ?? '',
				activeTab: derivedView,
				rendererKind,
				editor: model.editor,
				structuredSearch: hasStructuredSearch
					? createJsonArtifactSearchHandle({
							content: artifact.content ?? '',
							kind: isJsonlFile(artifact.file_name) ? 'jsonl' : 'json',
							onChange: () => undefined,
						})
					: null,
				contentContainer: model.container,
			},
			onEmit: { Navigated: () => undefined, RequestedClose: () => Msg.ClosedSearch() },
			view: (search) => {
				const searchBar =
					derived.searchEnabled && search.isOpen
						? ArtifactSearchBar(h, {
								query: search.query,
								totalMatches: search.totalMatches,
								currentIndex: search.currentIndex,
								parts: search,
							})
						: undefined
				const searchQuery = derived.searchEnabled ? search.query : ''
				const structuredSearch = hasStructuredSearch
					? { query: search.query, activeIndex: search.currentIndex }
					: undefined
				const viewer =
					artifact.task_id && artifact.resource_owner_user_id
						? WiredArtifactViewer(h, {
								key: 'wired',
								props: {
									artifactId,
									taskId: artifact.task_id,
									resourceOwnerUserId: artifact.resource_owner_user_id,
									displayMode: 'fullscreen',
									content: artifact.content,
									fileName: artifact.file_name,
									imageUrl: downloadUrl,
									storageType: artifact.storage_type ?? undefined,
									tabValue: derivedView,
									searchEnabled: derived.searchEnabled,
									canToggleSearch: derived.searchEnabled,
									searchQuery,
									searchCurrentMatch: search.searchCurrentMatch,
									structuredSearch,
									canFullscreen: derived.isPreviewable,
									hasSearchBar: searchBar !== undefined,
								},
								onEmit: viewerMessageOf,
								slots: { search: searchBar },
							})
						: UIArtifactViewer(h, {
								key: 'viewer',
								content: artifact.content,
								fileName: artifact.file_name,
								imageUrl: downloadUrl,
								storageType: artifact.storage_type ?? undefined,
								tabValue: derivedView,
								onTabValueChange: (view) => Msg.PickedLegacyView({ view }),
								onEditorCreated: (editor) => Msg.CreatedEditor({ editor }),
								searchEnabled: derived.searchEnabled,
								onSearchToggleRequest: derived.searchEnabled ? Msg.ClickedSearchToggle() : undefined,
								searchQuery,
								searchCurrentMatch: search.searchCurrentMatch,
								structuredSearchQuery: structuredSearch?.query,
								structuredSearchActiveIndex: structuredSearch?.activeIndex,
								showDownloadButton: true,
								children: searchBar,
							})

				return h.div
					.class(cn('p-4 w-full', derived.v2Active && 'h-full'))
					.onMount(CaptureContainer().pipe(Mount.map((container) => Msg.CapturedContainer({ container }))))
					.children(
						artifact.is_deleted
							? h.div
									.class('flex items-center gap-2 p-2 bg-muted rounded-md mb-4')
									.children(
										h.span
											.class('text-sm text-muted-foreground')
											.children('This artifact was deleted'),
										Button(h, { variant: 'outline', size: 'sm' })
											.disabled(model.isRestoring)
											.on('click', Msg.ClickedRestore())
											.children('Restore ', h.kbd.class('ml-1.5 text-xs').children('E')),
									)
							: undefined,
						viewer,
						model.isFullscreenModalOpen && downloadUrl
							? ArtifactFullscreenModal(h, {
									key: 'fullscreen',
									open: true,
									onOpenChange: (open) => (open ? Msg.OpenedFullscreen() : Msg.ClosedFullscreen()),
									fileName: artifact.file_name,
									url: downloadUrl,
									htmlSandbox:
										'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox',
								})
							: undefined,
					)
			},
		})
	},
})
