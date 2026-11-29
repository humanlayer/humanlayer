import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MobileArtifactSheet } from '../MobileArtifactSheet.ui'
import { mobileArtifactSheetCase } from './mobile-artifact-sheet.pair.config'

const DemoMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	SelectedArtifact: { artifactId: Schema.String },
	ClosedArtifact: {},
	ChangedViewMode: { mode: Schema.Literals(['rendered', 'raw']) },
})

// The production sheet, opened over a plain page like the React story's shell demo.
export const MobileArtifactSheetPairDemo = Html.component({
	name: 'MobileArtifactSheetPairDemo',
	props: Schema.Struct({ name: Schema.Literals(['list', 'markdown', 'empty', 'json']) }),
	model: Schema.Struct({
		open: Schema.Boolean,
		selectedId: Schema.NullOr(Schema.String),
		viewMode: Schema.Literals(['rendered', 'raw']),
	}),
	message: DemoMessage,
}).make({
	init: ({ props }) => ({
		open: true,
		selectedId: mobileArtifactSheetCase(props.name).selectedArtifactId,
		viewMode: 'rendered',
	}),
	update: {
		ChangedOpen: ($, { open }) => $.evolve({ open }),
		SelectedArtifact: ($, { artifactId }) => $.evolve({ selectedId: artifactId }),
		ClosedArtifact: ($) => $.evolve({ selectedId: null }),
		ChangedViewMode: ($, { mode }) => $.evolve({ viewMode: mode }),
	},
	view: (h, model) => {
		const config = mobileArtifactSheetCase(h.props.name)
		return h.div.class('flex flex-col h-dvh bg-background').children(
			h.div
				.class('flex items-center justify-between px-4 h-12 border-b border-border')
				.children(h.span.class('text-sm font-medium').children('Session Detail')),
			h.div
				.class('flex-1 flex items-center justify-center text-sm text-muted-foreground')
				.children('Tap the menu icon to open artifacts'),
			MobileArtifactSheet(h, {
				isOpen: model.open,
				onOpenChange: (open) => DemoMessage.ChangedOpen({ open }),
				artifacts: config.artifacts,
				selectedArtifactId: model.selectedId,
				selectedArtifactContent: config.selectedArtifactContent,
				onArtifactSelect: (artifactId) => DemoMessage.SelectedArtifact({ artifactId }),
				onArtifactClose: DemoMessage.ClosedArtifact(),
				viewMode: model.viewMode,
				onViewModeChange: (mode) => DemoMessage.ChangedViewMode({ mode: mode === 'raw' ? 'raw' : 'rendered' }),
			}),
		)
	},
})
