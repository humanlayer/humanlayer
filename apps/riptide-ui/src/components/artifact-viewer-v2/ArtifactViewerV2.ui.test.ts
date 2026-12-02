import { UiSchema } from '@effect/ui'
import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { RegisteredRouter } from '@tanstack/react-router'
import { Effect, Schema } from 'effect'
import { beforeEach, expect, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import { type ArtifactReview, READ_ONLY_PERSISTENCE } from './ArtifactViewerV2.ui'
import { ArtifactViewerV2 } from './ArtifactViewerV2.ui'

const Message = UiSchema.TaggedEnum({ Noted: {} })

// A component that places slots needs a parent.
const Parent = Html.component({
	name: 'ArtifactViewerV2Parent',
	props: Schema.Struct({
		viewMode: Schema.Literals(['rendered', 'raw', 'diff']),
		withReview: Schema.Boolean,
		hideHeader: Schema.Boolean,
		withSlots: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { Noted: ($) => $.model },
	view: (h) => {
		const review: ArtifactReview = {
			rows: [],
			authors: new Map(),
			commentsReady: true,
			persistence: READ_ONLY_PERSISTENCE,
			identity: { userId: 'user-1' },
			canModeratePublicComments: false,
			delivery: null,
		}
		return ArtifactViewerV2(h, {
			props: {
				artifactId: 'artifact-1',
				review: h.props.withReview ? review : null,
				content: '# Title\n\nBody.\n',
				fileName: 'notes.md',
				displayMode: 'sidebar',
				viewMode: h.props.viewMode,
				hideHeader: h.props.hideHeader,
				showSearchButton: true,
				hasSearchBar: h.props.withSlots,
			},
			onEmit: {
				RequestedViewMode: () => Message.Noted(),
				RequestedSearchToggle: () => Message.Noted(),
				CreatedEditor: () => Message.Noted(),
				RegisteredPresentationHandle: () => Message.Noted(),
				PickedVersionSource: () => Message.Noted(),
				PickedVersionDestination: () => Message.Noted(),
				RequestedVersionRetry: () => Message.Noted(),
			},
			slots: {
				actionsMenu: h.props.withSlots ? h.span.children('Actions') : undefined,
				search: h.props.withSlots ? h.p.children('Search bar') : undefined,
			},
		})
	},
})

beforeEach(() => {
	// SAFETY: the viewer reads the location's search and the deepest match's params when it starts; the stand-in has both.
	const router = { state: { location: { search: {} }, matches: [] } } as unknown as RegisteredRouter
	stageBridge(RouterBridge, router)
})

const render = (props: Parameters<typeof Parent.init>[0]) =>
	Effect.runPromise(HtmlServer.renderToHtml(Parent, props).pipe(Effect.map(({ html }) => html)))

const rendered = { viewMode: 'rendered', withReview: true, hideHeader: false, withSlots: true } as const

it('draws the header, the toggles, the document and the slots of the rendered view', async () => {
	const html = await render(rendered)
	expect(html).toContain('artifact-viewer-v2')
	expect(html).toContain('flex h-12 items-center gap-2 border-b border-border bg-background px-2')
	expect(html).toContain('Actions')
	expect(html).toContain('aria-label="Search in artifact"')
	expect(html).toContain('aria-label="Copy contents"')
	expect(html).toContain('aria-label="Toggle document outline"')
	expect(html).toContain('aria-pressed="false"')
	expect(html).toContain('artifact-viewer-v2-comment-layer')
	expect(html).toContain('artifact-viewer-v2-search')
	expect(html).toContain('Search bar')
	expect(html).toContain('tiptap-comment-wrapper')
})

it('leaves out the header and the search wrapper when asked', async () => {
	const html = await render({ ...rendered, hideHeader: true, withSlots: false })
	expect(html).not.toContain('h-12')
	expect(html).not.toContain('artifact-viewer-v2-search')
	expect(html).toContain('aria-label="Toggle document outline"')
})

it('draws the raw view in its own workspace', async () => {
	const html = await render({ ...rendered, viewMode: 'raw' })
	expect(html).toContain('artifact-viewer-v2-raw')
	expect(html).not.toContain('artifact-viewer-v2-comment-layer')
})

it('draws the notice of a diff that has no versions yet', async () => {
	const html = await render({ ...rendered, viewMode: 'diff', withReview: false })
	expect(html).toContain('Version comparison is unavailable.')
})
