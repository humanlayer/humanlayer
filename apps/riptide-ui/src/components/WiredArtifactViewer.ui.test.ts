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
		kind: Schema.Literals(['legacy', 'review']),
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
				mode:
					h.props.kind === 'legacy'
						? {
								kind: 'legacy',
								reviewHotkeys: false,
								canSwitchVersion: true,
								commentDeliveryOwner: 'legacy',
							}
						: {
								kind: 'review',
								reviewHotkeys: true,
								canSwitchVersion: true,
								commentDeliveryOwner: 'review',
							},
				displayMode: h.props.displayMode,
				content: '# Title',
				fileName: 'notes.md',
				canToggleSearch: true,
				hasSearchBar: true,
				shouldIgnoreMouseEvent: () => false,
			},
			onEmit: {
				RequestedViewMode: () => Message.Noted(),
				RequestedSearchToggle: () => Message.Noted(),
				RequestedExpand: () => Message.Noted(),
				RequestedCollapse: () => Message.Noted(),
				RequestedClose: () => Message.Noted(),
				RequestedFullscreen: () => Message.Noted(),
				CreatedEditor: () => Message.Noted(),
				RegisteredPresentationHandle: () => Message.Noted(),
				PickedVersionSource: () => Message.Noted(),
				PickedVersionDestination: () => Message.Noted(),
				RequestedVersionRetry: () => Message.Noted(),
				FinishedCommentScroll: () => Message.Noted(),
			},
			slots: { actionsMenu: h.span.children('Actions'), search: h.p.children('Search bar') },
		}),
})

const render = (props: { displayMode: 'sidebar' | 'fullscreen'; kind: 'legacy' | 'review' }) =>
	Effect.runPromise(HtmlServer.renderToHtml(Parent, props).pipe(Effect.map(({ html }) => html)))

it('draws the legacy viewer in the sidebar as one container around the viewer, with its header and slots', async () => {
	const html = await render({ displayMode: 'sidebar', kind: 'legacy' })
	expect(html).toContain('class="relative overflow-x-hidden"')
	expect(html).toContain('aria-label="Search in artifact"')
	expect(html).toContain('Actions')
	expect(html).toContain('Search bar')
	expect(html).not.toContain('resizable-panel-group')
})

it('draws the legacy viewer in fullscreen as the artifact and the comment panel in a resizable group', async () => {
	const html = await render({ displayMode: 'fullscreen', kind: 'legacy' })
	expect(html).toContain('data-slot="resizable-panel-group"')
	expect(html).toContain('h-auto w-full overflow-visible')
	expect(html).toContain('data-slot="resizable-handle"')
	expect(html).toContain('sticky top-0 h-[calc(100vh-49px)] self-start border-l border-border')
	expect(html).toContain('id="artifact"')
	expect(html).toContain('id="comments"')
	expect(html).toContain('class="p-3"')
})

it('draws the review viewer instead of the legacy container', async () => {
	const html = await render({ displayMode: 'sidebar', kind: 'review' })
	expect(html).not.toContain('relative overflow-x-hidden')
	expect(html).toContain('artifact-viewer-v2')
})
