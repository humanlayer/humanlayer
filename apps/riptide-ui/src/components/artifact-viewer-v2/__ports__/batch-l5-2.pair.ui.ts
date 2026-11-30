import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { AnchorV2, ArtifactDeliveryCapability, ArtifactDeliveryMode } from '@humanlayer/ui/artifact-viewer-v2'
import { Schema } from 'effect'

import { ArtifactCommentComposer } from '../comments/ArtifactCommentComposer.ui'
import { ArtifactCommentDocumentLayer } from '../comments/ArtifactCommentDocumentLayer.ui'
import { ArtifactBulkDelivery } from '../delivery/ArtifactBulkDelivery.ui'
import { ReadonlyArtifactViewerV2 } from '../ReadonlyArtifactViewerV2.ui'

export const BULK_SCENARIOS = ['send', 'copy', 'recovery', 'pending'] as const
export type BulkScenario = (typeof BULK_SCENARIOS)[number]

const SEND: ArtifactDeliveryCapability = { kind: 'send', sessionId: 'session-1' }
const COPY: ArtifactDeliveryCapability = { kind: 'copy' }

export const bulkFixture = (scenario: BulkScenario) => ({
	capability: scenario === 'copy' ? COPY : SEND,
	count: 4,
	pending: scenario === 'pending',
	error: scenario === 'recovery' ? 'Sent, but comments could not be resolved.' : null,
	hasRecovery: scenario === 'recovery',
})

const BulkMessage = UiSchema.TaggedEnum({
	ClickedCopy: {},
	ClickedDeliver: { mode: Schema.Literals(['send', 'send-and-resolve']) },
	PickedMode: { mode: Schema.Literals(['send', 'send-and-resolve']) },
	ClickedResolveSentComments: {},
})

export const ArtifactBulkDeliveryDemo = Html.component({
	name: 'ArtifactBulkDeliveryDemo',
	props: Schema.Struct({ scenario: Schema.Literals(BULK_SCENARIOS) }),
	model: Schema.Struct({ mode: Schema.Literals(['send', 'send-and-resolve']) }),
	message: BulkMessage,
}).make({
	init: () => ({ mode: 'send-and-resolve' as ArtifactDeliveryMode }),
	update: {
		ClickedCopy: ($) => $.model,
		ClickedDeliver: ($) => $.model,
		PickedMode: ($, { mode }) => $.evolve({ mode }),
		ClickedResolveSentComments: ($) => $.model,
	},
	view: (h, model) => {
		const fixture = bulkFixture(h.props.scenario)
		return ArtifactBulkDelivery(h, {
			capability: fixture.capability,
			mode: model.mode,
			count: fixture.count,
			pending: fixture.pending,
			error: fixture.error,
			primaryLabel: h.props.scenario === 'pending' ? 'Send Comments' : undefined,
			onCopy: () => BulkMessage.ClickedCopy(),
			onDeliver: (mode) => BulkMessage.ClickedDeliver({ mode }),
			onModeChange: (mode) => BulkMessage.PickedMode({ mode }),
			onResolveSentComments: fixture.hasRecovery ? () => BulkMessage.ClickedResolveSentComments() : null,
		})
	},
})

export const COMPOSER_ANCHOR: AnchorV2 = {
	v: 2,
	scope: 'block',
	selectedText: 'A paragraph to comment on.',
	start: {
		blockType: 'paragraph',
		blockText: 'A paragraph to comment on.',
		previousBlockText: null,
		nextBlockText: null,
		offset: 0,
	},
	end: {
		blockType: 'paragraph',
		blockText: 'A paragraph to comment on.',
		previousBlockText: null,
		nextBlockText: null,
		offset: 26,
	},
}

export const composerFixture = () => ({ anchor: COMPOSER_ANCHOR, rect: new DOMRect(40, 40, 400, 24) })

const ComposerMessage = UiSchema.TaggedEnum({
	RequestedCloseComposer: {},
	RequestedDismissTarget: {},
	RequestedSubmitVerdict: { kind: Schema.Literals(['deletion', 'approval']) },
})

export const ArtifactCommentComposerDemo = Html.component({
	name: 'ArtifactCommentComposerDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: ComposerMessage,
}).make({
	init: () => ({}),
	update: {
		RequestedCloseComposer: ($) => $.model,
		RequestedDismissTarget: ($) => $.model,
		RequestedSubmitVerdict: ($) => $.model,
	},
	view: (h) =>
		h.div.children(
			ArtifactCommentComposer(h, {
				artifactId: 'artifact-pair',
				composer: composerFixture(),
				submitComment: () => Promise.resolve(true),
				currentUserDisplayName: 'Ada Lovelace',
				currentUserAvatarUrl: undefined,
				onCloseComposer: () => ComposerMessage.RequestedCloseComposer(),
				onDismissTarget: () => ComposerMessage.RequestedDismissTarget(),
				onSubmitVerdict: (kind) => ComposerMessage.RequestedSubmitVerdict({ kind }),
			}),
		),
})

const LayerMessage = UiSchema.TaggedEnum({ ChangedNothing: {} })

export const ArtifactCommentDocumentLayerDemo = Html.component({
	name: 'ArtifactCommentDocumentLayerDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: LayerMessage,
}).make({
	init: () => ({}),
	update: { ChangedNothing: ($) => $.model },
	view: (h) =>
		ArtifactCommentDocumentLayer(h, {
			props: { editor: null, blocks: [], threads: [], highlights: [] },
			onEmit: {
				RequestedActivateThread: () => undefined,
				RequestedComposeBlock: () => undefined,
				HoveredThread: () => undefined,
			},
			slots: { document: h.p.class('p-4 text-sm').children('Document body') },
		}),
})

export const VIEWER_MARKDOWN =
	'# Release notes\n\nA paragraph with **bold** text and a [link](https://example.com).\n\n- first\n- second\n\n```ts\nconst answer = 42\n```\n'

const ViewerMessage = UiSchema.TaggedEnum({ RequestedViewMode: {}, RequestedSearchToggle: {}, CreatedEditor: {} })

// A parent for the viewer: a component that places slots needs one.
export const ReadonlyArtifactViewerV2Demo = Html.component({
	name: 'ReadonlyArtifactViewerV2Demo',
	props: Schema.Struct({
		viewMode: Schema.Literals(['rendered', 'raw']),
		displayMode: Schema.Literals(['sidebar', 'fullscreen']),
		hideHeader: Schema.Boolean,
		withSlots: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: ViewerMessage,
}).make({
	init: () => ({}),
	update: {
		RequestedViewMode: ($) => $.model,
		RequestedSearchToggle: ($) => $.model,
		CreatedEditor: ($) => $.model,
	},
	view: (h) =>
		ReadonlyArtifactViewerV2(h, {
			props: {
				content: VIEWER_MARKDOWN,
				fileName: 'notes.md',
				displayMode: h.props.displayMode,
				viewMode: h.props.viewMode,
				showSearchButton: !h.props.hideHeader,
				hideHeader: h.props.hideHeader,
				hasSearchBar: h.props.withSlots,
			},
			onEmit: {
				CreatedEditor: () => ViewerMessage.CreatedEditor(),
				RequestedViewMode: () => ViewerMessage.RequestedViewMode(),
				RequestedSearchToggle: () => ViewerMessage.RequestedSearchToggle(),
			},
			slots: {
				actionsMenu: h.props.withSlots ? h.span.class('text-xs').children('Actions') : undefined,
				search: h.props.withSlots ? h.p.class('text-xs').children('Search bar') : undefined,
			},
		}),
})
