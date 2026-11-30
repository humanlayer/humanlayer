import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ArtifactViewer } from '@humanlayer/ui/components/artifact-viewer.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isStructuredArtifactFile } from '@humanlayer/ui/lib/file-types'
import type { CustomLanguageRenderersUi } from '@humanlayer/ui/markdown-viewer/CodeBlock.ui'
import { Schema, Stream } from 'effect'

import {
	ReadonlyArtifactViewerV2,
	ReadonlyArtifactViewerV2Events,
} from '@/components/artifact-viewer-v2/ReadonlyArtifactViewerV2.ui'
import { ArtifactViewerVersionToggle, forceLegacyViewerStream } from '@/components/ArtifactViewerVersionToggle.ui'
import { riptideLanguageRenderersUi } from '@/components/markdown-viewer/MarkdownViewerWithTaskArtifact.ui'
import {
	WiredArtifactViewer,
	WiredArtifactViewerEvents,
	WiredArtifactViewerProps,
} from '@/components/WiredArtifactViewer.ui'
import {
	htmlArtifactDocumentEnabled,
	htmlArtifactDocumentStream,
} from '@/hooks/live-queries/useHtmlArtifactDocument.ui'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { type ArtifactViewerMode, resolveArtifactViewerMode } from '@/lib/artifact-viewer-mode'

// The port of `ArtifactViewerSurface`, the one place that picks the artifact viewer for a file and a mode.
//
//   ArtifactViewerSurface(h, {
//     props: { content, displayMode, artifactId?, taskId?, resourceOwnerUserId?, organizationId?, currentUserId?, mode?, fileName?,
//              hasSearchBar?, canToggleSearch?, shouldIgnoreMouseEvent?, versionDiff?, customLanguageRenderers?, ...the viewer props of
//              `WiredArtifactViewer` },
//     onEmit: { the events of `WiredArtifactViewer` },
//     slots: { actionsMenu?, search? },
//   })
//
// What React took as callbacks, refs and children is what `WiredArtifactViewer` takes (its header comment lists them):
// `actionsMenu` and `children` are the `actionsMenu` and `search` slots (`hasSearchBar` is the truthiness of `children`), `editorRef` is
// `CreatedEditor`, `presentationHandleRef` is `RegisteredPresentationHandle`, `onScrollComplete` is `FinishedCommentScroll`.
// The version toggle is drawn after the `actionsMenu` slot, as React drew it. A review or legacy-with-comments mode without
// `artifactId`, `taskId` and `resourceOwnerUserId` fails the view, as React threw. Which viewer shows changes with the mode,
// the file and the store's `forceLegacyViewer`: the mode is derived in the view, so it follows each of them.

type WiredEvent = typeof WiredArtifactViewerEvents.Type
type ReadonlyEvent = typeof ReadonlyArtifactViewerV2Events.Type

const Events = WiredArtifactViewerEvents

export const ArtifactViewerSurfaceProps = Schema.Struct({
	...WiredArtifactViewerProps.fields,
	artifactId: Schema.optional(Schema.NullOr(Schema.String)),
	taskId: Schema.optional(Schema.NullOr(Schema.String)),
	resourceOwnerUserId: Schema.optional(Schema.NullOr(Schema.String)),
	organizationId: Schema.optional(Schema.NullOr(Schema.String)),
	currentUserId: Schema.optional(Schema.NullOr(Schema.String)),
	/** An authoritative host decision, when the session already resolved it. */
	mode: Schema.optional(opaque<ArtifactViewerMode>()),
	shouldIgnoreMouseEvent: Schema.optional(opaque<() => boolean>()),
	customLanguageRenderers: Schema.optional(opaque<CustomLanguageRenderersUi>()),
})

const ArtifactViewerSurfaceMessage = UiSchema.TaggedEnum({
	ChangedHtmlSrcDoc: { srcDoc: Schema.NullOr(Schema.String) },
	ChangedForceLegacyViewer: { forceLegacyViewer: Schema.Boolean },
	ForwardedViewerEvent: { event: opaque<WiredEvent>() },
})

const forwardReadonlyEvent = (event: ReadonlyEvent): WiredEvent =>
	ReadonlyArtifactViewerV2Events.match(event, {
		CreatedEditor: ({ editor }): WiredEvent => Events.CreatedEditor({ editor }),
		RequestedViewMode: ({ mode }): WiredEvent => Events.RequestedViewMode({ mode }),
		RequestedSearchToggle: (): WiredEvent => Events.RequestedSearchToggle(),
	})

const allowMouseEvents = () => false

const forceLegacyViewerOf = (artifactId: string | null | undefined) =>
	artifactId ? !!useArtifactViewerStore.getState().forceLegacyViewerByArtifactId[artifactId] : false

export const ArtifactViewerSurface = Html.component({
	name: 'ArtifactViewerSurface',
	props: ArtifactViewerSurfaceProps,
	model: Schema.Struct({ htmlSrcDoc: Schema.NullOr(Schema.String), forceLegacyViewer: Schema.Boolean }),
	message: ArtifactViewerSurfaceMessage,
	events: WiredArtifactViewerEvents,
	slots: ['actionsMenu', 'search'],
	restore: false,
}).make({
	init: ({ props }) => ({ htmlSrcDoc: null, forceLegacyViewer: forceLegacyViewerOf(props.artifactId) }),
	update: {
		ChangedHtmlSrcDoc: ($, { srcDoc }) => $.evolve({ htmlSrcDoc: srcDoc }),
		ChangedForceLegacyViewer: ($, { forceLegacyViewer }) => $.evolve({ forceLegacyViewer }),
		ForwardedViewerEvent: ($, { event }) => $.emit(event),
	},
	subscriptions: ({ props }) => [
		// `useHtmlArtifactDocument`: null unless an HTML artifact stored in S3 needs its relative assets rewritten.
		Subscription.make(
			'html-src-doc',
			[
				props.artifactId ?? null,
				props.fileName ?? null,
				props.imageUrl ?? null,
				props.storageType ?? null,
				props.iframeRenderKey?.toString() ?? null,
			],
			([artifactId, fileName, imageUrl, storageType, iframeRenderKey]) => {
				const input = {
					artifactId,
					fileName: fileName ?? undefined,
					imageUrl,
					storageType: storageType ?? undefined,
					iframeRenderKey,
				}
				return htmlArtifactDocumentStream(input).pipe(
					Stream.map((result) =>
						ArtifactViewerSurfaceMessage.ChangedHtmlSrcDoc({
							srcDoc: htmlArtifactDocumentEnabled(input) ? (result.data ?? null) : null,
						}),
					),
				)
			},
		),
		Subscription.make('force-legacy-viewer', [props.artifactId ? props.artifactId : null], ([artifactId]) =>
			(artifactId === null ? Stream.make(false) : forceLegacyViewerStream(artifactId)).pipe(
				Stream.map((forceLegacyViewer) =>
					ArtifactViewerSurfaceMessage.ChangedForceLegacyViewer({ forceLegacyViewer }),
				),
			),
		),
	],
	view: (h, model) => {
		const props = h.props
		const { artifactId, taskId, resourceOwnerUserId } = props
		const mode =
			props.mode ??
			resolveArtifactViewerMode({
				artifactId,
				fileName: props.fileName,
				forceLegacyViewer: model.forceLegacyViewer,
				commentContext: {
					taskId,
					resourceOwnerUserId,
					organizationId: props.organizationId,
					userId: props.currentUserId,
				},
			})
		const forward = (event: WiredEvent) => ArtifactViewerSurfaceMessage.ForwardedViewerEvent({ event })
		const viewMode = props.tabValue ?? props.defaultView ?? 'rendered'
		const searchSlot = props.hasSearchBar === true ? h.slots.search : undefined
		// The host's menu, then the version toggle: each branch places the slot once.
		const versionToggle = () =>
			artifactId && mode.canSwitchVersion
				? ArtifactViewerVersionToggle(h, { props: { artifactId, canSwitchVersion: mode.canSwitchVersion } })
				: null
		const actionsMenu = () => [h.slots.actionsMenu, versionToggle()]
		// `ArtifactViewer` of the generic and the legacy-readonly branches, with the props React spread into it.
		const legacyViewer = (
			menu: ReturnType<typeof actionsMenu> | typeof h.slots.actionsMenu,
			hideCommentGutter: boolean,
		) =>
			ArtifactViewer(h, {
				content: props.content,
				fileName: props.fileName,
				imageUrl: props.imageUrl,
				htmlSrcDoc: model.htmlSrcDoc,
				iframeRenderKey: props.iframeRenderKey,
				storageType: props.storageType,
				class: props.class,
				defaultView: props.defaultView,
				tabValue: props.tabValue,
				onTabValueChange: (value) => forward(Events.RequestedViewMode({ mode: value })),
				showResizeHotkeys: props.showResizeHotkeys,
				stickyHeader: props.stickyHeader,
				onExpand: props.canExpand === true ? forward(Events.RequestedExpand()) : undefined,
				onCollapse: props.canCollapse === true ? forward(Events.RequestedCollapse()) : undefined,
				noBorder: props.noBorder,
				onClose: props.canClose === true ? forward(Events.RequestedClose()) : undefined,
				actionsMenu: menu,
				showHotkeyHints: props.showHotkeyHints,
				onFullscreen: props.canFullscreen === true ? forward(Events.RequestedFullscreen()) : undefined,
				isFullscreen: props.isFullscreen,
				hideHeader: props.hideHeader,
				onEditorCreated: (editor) => forward(Events.CreatedEditor({ editor })),
				hideCommentGutter: hideCommentGutter ? true : props.hideCommentGutter,
				compactCommentGutter: props.compactCommentGutter,
				customLanguageRenderers: hideCommentGutter
					? (props.customLanguageRenderers ?? riptideLanguageRenderersUi)
					: props.customLanguageRenderers,
				children: searchSlot,
				searchEnabled: props.searchEnabled,
				onSearchToggleRequest:
					props.canToggleSearch === true ? forward(Events.RequestedSearchToggle()) : undefined,
				searchQuery: props.searchQuery,
				searchCurrentMatch: props.searchCurrentMatch ?? undefined,
				showDownloadButton: props.showDownloadButton,
				structuredSearchQuery: props.structuredSearch?.query,
				structuredSearchActiveIndex: props.structuredSearch?.activeIndex,
			})
		// `searchEnabled && onSearchToggleRequest`.
		const showSearchButton = props.searchEnabled !== false && props.canToggleSearch === true

		if (mode.kind === 'generic') {
			if (isStructuredArtifactFile(props.fileName ?? '')) {
				const fileName = props.fileName ?? 'artifact.json'
				return ReadonlyArtifactViewerV2(h, {
					key: `${fileName}:${props.content}`,
					props: {
						content: props.content,
						fileName,
						displayMode: props.displayMode,
						viewMode,
						searchQuery: props.searchQuery,
						searchCurrentMatch: props.searchCurrentMatch,
						structuredSearch: props.structuredSearch,
						showSearchButton,
						hideHeader: props.hideHeader,
						hasSearchBar: props.hasSearchBar,
					},
					onEmit: (event) => forward(forwardReadonlyEvent(event)),
					slots: { actionsMenu: h.slots.actionsMenu, search: h.slots.search },
				})
			}

			return legacyViewer(h.slots.actionsMenu, false)
		}

		if (mode.kind === 'review' || (mode.kind === 'legacy' && mode.commentDeliveryOwner === 'legacy')) {
			if (!artifactId || !taskId || !resourceOwnerUserId) {
				throw new Error('Wired artifact review mode requires artifact, task, and resource owner context')
			}

			return WiredArtifactViewer(h, {
				props: {
					...props,
					htmlSrcDoc: model.htmlSrcDoc,
					artifactId,
					taskId,
					resourceOwnerUserId,
					mode,
					shouldIgnoreMouseEvent: props.shouldIgnoreMouseEvent ?? allowMouseEvents,
				},
				onEmit: (event) => forward(event),
				slots: { actionsMenu: actionsMenu(), search: h.slots.search },
			})
		}

		if (mode.kind === 'review-readonly') {
			const fileName = props.fileName ?? 'artifact.md'
			return ReadonlyArtifactViewerV2(h, {
				key: `${fileName}:${props.content}`,
				props: {
					content: props.content,
					fileName,
					displayMode: props.displayMode,
					viewMode,
					searchQuery: props.searchQuery,
					searchCurrentMatch: props.searchCurrentMatch,
					showSearchButton,
					hideHeader: props.hideHeader,
					hasSearchBar: props.hasSearchBar,
					customLanguageRenderers: props.customLanguageRenderers ?? riptideLanguageRenderersUi,
				},
				onEmit: (event) => forward(forwardReadonlyEvent(event)),
				slots: { actionsMenu: actionsMenu(), search: h.slots.search },
			})
		}

		return legacyViewer(actionsMenu(), true)
	},
})
