import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ArtifactDocument } from '@humanlayer/ui/artifact-viewer-v2/layout/ArtifactDocument.ui'
import { ArtifactViewerV2 } from '@humanlayer/ui/artifact-viewer-v2/layout/ArtifactViewerV2.ui'
import { ArtifactViewerWorkspace } from '@humanlayer/ui/artifact-viewer-v2/layout/ArtifactViewerWorkspace.ui'
import { ArtifactViewerDisplay } from '@humanlayer/ui/artifact-viewer-v2/viewer/ArtifactViewerDisplay.ui'
import { MarkdownViewerV2 } from '@humanlayer/ui/artifact-viewer-v2/viewer/MarkdownViewerV2.ui'
import { markdownViewerV2EditorStream } from '@humanlayer/ui/artifact-viewer-v2/viewer/useMarkdownViewerV2Editor.ui'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { ArtifactViewerTabs, ContentCopyButton } from '@humanlayer/ui/components/artifact-viewer.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { CustomLanguageRenderersUi } from '@humanlayer/ui/markdown-viewer/CodeBlock.ui'
import type { ArtifactSearchCurrentMatch } from '@humanlayer/ui/markdown-viewer/useArtifactSearch.ui'
import type { Editor } from '@tiptap/core'
import { Schema, Stream } from 'effect'
import { Search } from 'lucide'

export const ReadonlyArtifactViewerV2Props = Schema.Struct({
	content: Schema.String,
	fileName: Schema.String,
	displayMode: Schema.Literals(['sidebar', 'fullscreen']),
	viewMode: opaque<ArtifactViewMode>(),
	searchQuery: Schema.optional(Schema.String),
	searchCurrentMatch: Schema.optional(opaque<ArtifactSearchCurrentMatch | null>()),
	// React's `structuredSearchRef` handle: the query and active index the JSON tree shows.
	structuredSearch: Schema.optional(Schema.Struct({ query: Schema.String, activeIndex: Schema.Number })),
	// React's `searchEnabled && onSearchToggleRequest`: whether the header has the search button.
	showSearchButton: Schema.optional(Schema.Boolean),
	hideHeader: Schema.optional(Schema.Boolean),
	// React's `children` were truthy: pass the `search` slot only when this is true.
	hasSearchBar: Schema.optional(Schema.Boolean),
	customLanguageRenderers: Schema.optional(opaque<CustomLanguageRenderersUi>()),
})

const ReadonlyArtifactViewerV2Message = UiSchema.TaggedEnum({
	CreatedEditor: { editor: opaque<Editor>() },
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
	ClickedSearchButton: {},
})

export const ReadonlyArtifactViewerV2Events = UiSchema.TaggedEnum({
	// The editor for the current content, once it exists (React's `externalEditorRef.current`).
	CreatedEditor: { editor: opaque<Editor>() },
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedSearchToggle: {},
})

// Read-only Artifact Viewer V2: the header (view tabs, the `actionsMenu` slot, the search button, copy) over the rendered
// or raw document. The `search` slot (React's `children`) draws above the document; give a new `content` or `fileName`
// the instance of a new document and the editor is created again. Not reported: the editor going away (React cleared its ref).
//   ReadonlyArtifactViewerV2(h, { props, onEmit: { CreatedEditor, RequestedViewMode: ({ mode }) => msg, RequestedSearchToggle },
//     slots: { actionsMenu?, search?, outline: undefined, rail: undefined } })
export const ReadonlyArtifactViewerV2 = Html.component({
	name: 'ReadonlyArtifactViewerV2',
	props: ReadonlyArtifactViewerV2Props,
	model: Schema.Struct({ editor: Schema.NullOr(opaque<Editor>()) }),
	message: ReadonlyArtifactViewerV2Message,
	events: ReadonlyArtifactViewerV2Events,
	slots: ['actionsMenu', 'search'],
}).make({
	init: () => ({ editor: null }),
	update: {
		CreatedEditor: ($, { editor }) =>
			$.evolve({ editor }).emit(ReadonlyArtifactViewerV2Events.CreatedEditor({ editor })),
		PickedViewMode: ($, { mode }) => $.emit(ReadonlyArtifactViewerV2Events.RequestedViewMode({ mode })),
		ClickedSearchButton: ($) => $.emit(ReadonlyArtifactViewerV2Events.RequestedSearchToggle()),
	},
	subscriptions: ({ props }) => [
		Subscription.make('editor', [props.content], ([content]) =>
			markdownViewerV2EditorStream({ content, customLanguageRenderers: props.customLanguageRenderers }).pipe(
				Stream.map((editor) => ReadonlyArtifactViewerV2Message.CreatedEditor({ editor })),
			),
		),
	],
	view: (h, model) => {
		const props = h.props
		return ArtifactViewerV2(h).children(
			h.span.attr('hidden', ''),
			props.hideHeader
				? null
				: h.div.class('flex h-12 items-center gap-2 border-b border-border bg-background px-2').children(
						ArtifactViewerTabs(h, {
							value: props.viewMode,
							onValueChange: (mode) => ReadonlyArtifactViewerV2Message.PickedViewMode({ mode }),
							fileName: props.fileName,
							variant: 'underline',
						}),
						h.slots.actionsMenu,
						props.showSearchButton
							? Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })
									.on('click', ReadonlyArtifactViewerV2Message.ClickedSearchButton())
									.attr('aria-label', 'Search in artifact')
									.children(Icon(h, 'Search', Search, { class: 'h-3 w-3' }))
							: null,
						ContentCopyButton(h, { key: 'copy', content: props.content }),
					),
			ArtifactViewerWorkspace(h, {
				props: {
					hasOutline: false,
					hasRail: false,
					layoutId:
						props.viewMode === 'rendered'
							? `${props.displayMode}-readonly`
							: `${props.displayMode}-readonly-raw`,
				},
				onEmit: { Settled: () => undefined },
				slots: {
					document: ArtifactDocument(h).children(
						props.hasSearchBar ? h.div.class('artifact-viewer-v2-search').children(h.slots.search) : null,
						ArtifactViewerDisplay(h, {
							content: props.content,
							fileName: props.fileName,
							viewMode: props.viewMode === 'rendered' ? 'rendered' : 'raw',
							renderedMarkdown: [MarkdownViewerV2(h, { editor: model.editor })],
							searchQuery: props.searchQuery,
							searchCurrentMatch: props.searchCurrentMatch,
							structuredSearch: props.structuredSearch,
						}),
					),
				},
			}),
		)
	},
})
