import { UiSchema } from '@effect/ui'
import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { ReadonlyArtifactViewerV2 } from './ReadonlyArtifactViewerV2.ui'

const Message = UiSchema.TaggedEnum({ Noted: {} })

// A component that places slots needs a parent.
const Parent = Html.component({
	name: 'ReadonlyArtifactViewerV2Parent',
	props: Schema.Struct({ hideHeader: Schema.Boolean, withSlots: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { Noted: ($) => $.model },
	view: (h) =>
		ReadonlyArtifactViewerV2(h, {
			props: {
				content: '# Title',
				fileName: 'notes.md',
				displayMode: 'sidebar',
				viewMode: 'rendered',
				showSearchButton: !h.props.hideHeader,
				hideHeader: h.props.hideHeader,
				hasSearchBar: h.props.withSlots,
			},
			onEmit: {
				CreatedEditor: () => Message.Noted(),
				RequestedViewMode: () => Message.Noted(),
				RequestedSearchToggle: () => Message.Noted(),
			},
			slots: {
				actionsMenu: h.props.withSlots ? h.span.children('Actions') : undefined,
				search: h.props.withSlots ? h.p.children('Search bar') : undefined,
			},
		}),
})

const render = (props: { hideHeader: boolean; withSlots: boolean }) =>
	Effect.runPromise(HtmlServer.renderToHtml(Parent, props).pipe(Effect.map(({ html }) => html)))

it('draws the header with the view tabs, the slots, the search button and the copy button', async () => {
	const html = await render({ hideHeader: false, withSlots: true })
	expect(html).toContain('flex h-12 items-center gap-2 border-b border-border bg-background px-2')
	expect(html).toContain('Actions')
	expect(html).toContain('aria-label="Search in artifact"')
	expect(html).toContain('aria-label="Copy contents"')
	expect(html).toContain('artifact-viewer-v2-search')
	expect(html).toContain('Search bar')
	expect(html).toContain('tiptap-comment-wrapper')
})

it('leaves out the header, the search button and the search wrapper when asked', async () => {
	const html = await render({ hideHeader: true, withSlots: false })
	expect(html).not.toContain('h-12')
	expect(html).not.toContain('aria-label="Search in artifact"')
	expect(html).not.toContain('artifact-viewer-v2-search')
})
