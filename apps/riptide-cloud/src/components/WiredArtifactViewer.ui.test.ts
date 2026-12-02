import { UiSchema } from '@effect/ui'
import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { WiredArtifactViewer } from './WiredArtifactViewer.ui'

const Message = UiSchema.TaggedEnum({ Noted: {} })

// A component that places slots needs a parent.
const Parent = Html.component({
	name: 'WiredArtifactViewerParent',
	props: Schema.Struct({
		displayMode: Schema.Literals(['sidebar', 'fullscreen']),
		fileName: Schema.String,
	}),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { Noted: ($) => $.model },
	view: (h) =>
		WiredArtifactViewer(h, {
			props: {
				artifactId: 'artifact-1',
				taskId: 'task-1',
				resourceOwnerUserId: 'user-1',
				displayMode: h.props.displayMode,
				content: '# Title',
				fileName: h.props.fileName,
				canToggleSearch: true,
				hasSearchBar: true,
			},
			onEmit: {
				RequestedViewMode: () => Message.Noted(),
				RequestedSearchToggle: () => Message.Noted(),
				RequestedExpand: () => Message.Noted(),
				RequestedCollapse: () => Message.Noted(),
				RequestedClose: () => Message.Noted(),
				RequestedFullscreen: () => Message.Noted(),
				CreatedEditor: () => Message.Noted(),
			},
			slots: { actionsMenu: h.span.children('Actions'), search: h.p.children('Search bar') },
		}),
})

const render = (props: { displayMode: 'sidebar' | 'fullscreen'; fileName: string }) =>
	Effect.runPromise(HtmlServer.renderToHtml(Parent, props).pipe(Effect.map(({ html }) => html)))

it('draws the legacy viewer in the sidebar as one container around the viewer, with its slots', async () => {
	const html = await render({ displayMode: 'sidebar', fileName: 'notes.txt' })
	expect(html).toContain('class="relative overflow-x-hidden"')
	expect(html).toContain('Actions')
	expect(html).toContain('Search bar')
	expect(html).not.toContain('resizable-panel-group')
})

it('draws the legacy viewer in fullscreen as the artifact and the comment panel in a resizable group', async () => {
	const html = await render({ displayMode: 'fullscreen', fileName: 'notes.txt' })
	expect(html).toContain('data-slot="resizable-panel-group"')
	expect(html).toContain('flex-1 min-h-0')
	expect(html).toContain('data-slot="resizable-handle"')
	expect(html).toContain('id="artifact"')
	expect(html).toContain('id="comments"')
	expect(html).toContain('h-full border-l border-border overflow-auto p-3')
})

it('draws the review viewer for a Markdown file instead of the legacy container', async () => {
	const html = await render({ displayMode: 'sidebar', fileName: 'notes.md' })
	expect(html).not.toContain('relative overflow-x-hidden')
	expect(html).toContain('artifact-viewer-v2')
})
