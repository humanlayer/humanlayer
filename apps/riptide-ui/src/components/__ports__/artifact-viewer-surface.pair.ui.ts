import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactViewerSurface } from '../ArtifactViewerSurface.ui'

export const SURFACE_MARKDOWN =
	'# Release notes\n\nA paragraph with **bold** text and a [link](https://example.com).\n\n- first\n- second\n'
export const SURFACE_JSON = '{"name":"riptide","items":[1,2,3],"nested":{"ok":true}}'
export const SURFACE_TEXT = 'plain text line one\nplain text line two\n'

export const SURFACE_SCENARIOS = ['review-readonly', 'json', 'text', 'legacy-readonly'] as const
export type SurfaceScenario = (typeof SURFACE_SCENARIOS)[number]

export const surfaceFixture = (scenario: SurfaceScenario) => {
	switch (scenario) {
		case 'review-readonly':
			return { fileName: 'notes.md', content: SURFACE_MARKDOWN, artifactId: 'artifact-1' }
		case 'legacy-readonly':
			return { fileName: 'notes.md', content: SURFACE_MARKDOWN, artifactId: 'artifact-1' }
		case 'json':
			return { fileName: 'data.json', content: SURFACE_JSON, artifactId: 'artifact-2' }
		case 'text':
			return { fileName: 'notes.txt', content: SURFACE_TEXT, artifactId: 'artifact-3' }
	}
}

// A parent for the surface: a component that places slots needs one.
export const ArtifactViewerSurfaceDemo = Html.component({
	name: 'ArtifactViewerSurfaceDemo',
	props: Schema.Struct({ scenario: Schema.Literals(SURFACE_SCENARIOS) }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) => {
		const fixture = surfaceFixture(h.props.scenario)
		return ArtifactViewerSurface(h, {
			props: {
				...fixture,
				displayMode: 'sidebar',
				canToggleSearch: true,
				hasSearchBar: true,
				mode:
					h.props.scenario === 'legacy-readonly'
						? { kind: 'legacy', reviewHotkeys: false, canSwitchVersion: true, commentDeliveryOwner: 'none' }
						: undefined,
			},
			onEmit: () => undefined,
			slots: {
				actionsMenu: h.span.class('text-xs').children('Actions'),
				search: h.p.class('text-xs').children('Search bar'),
			},
		})
	},
})
