import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	decideDocumentReviewClick,
	deriveDocumentReviewFacts,
	type CommentHighlightRange,
	type Editor,
	type NavigableBlock,
	type ProjectedCommentThread,
} from '@humanlayer/ui/artifact-viewer-v2'
import { CommentApproximateMarkerOverlayV2 } from '@humanlayer/ui/artifact-viewer-v2/overlay/CommentApproximateMarkerOverlayV2.ui'
import { CommentGutterOverlayV2 } from '@humanlayer/ui/artifact-viewer-v2/overlay/CommentGutterOverlayV2.ui'
import { CommentRangeRailOverlayV2 } from '@humanlayer/ui/artifact-viewer-v2/overlay/CommentRangeRailOverlayV2.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'

const EMPTY_ACTIVE_ROOT_IDS: ReadonlySet<string> = new Set()

const IGNORED_CLICK_TARGETS =
	'.artifact-viewer-v2-heading-disclosure, .artifact-viewer-v2-comment-gutter-item, .artifact-viewer-v2-approximate-marker-pill'

type ClickDecision = Exclude<ReturnType<typeof decideDocumentReviewClick>, { kind: 'ignore' }>

// Put on the layer: what React's `onClick` did. A click on the document that is not on a control, with no text selected,
// resolves to the position under the pointer, and that position to a thread to open or a block to comment on.
const DecideDocumentClick = Mount.makeStream(
	'DecideDocumentClick',
	{
		args: {
			editor: opaque<Editor | null>(),
			blocks: opaque<NavigableBlock[]>(),
			highlights: opaque<CommentHighlightRange[]>(),
		},
	},
	(node: HTMLElement, args, changes) =>
		Stream.callback<ClickDecision>(
			Effect.fnUntraced(function* (queue) {
				let latest = args
				const onClick = (event: MouseEvent) => {
					const view = latest.editor?.view
					if (!view) {
						return
					}
					if (!(event.target instanceof Node) || !node.contains(event.target)) {
						return
					}
					const target = event.target instanceof Element ? event.target : null
					if (target?.closest(IGNORED_CLICK_TARGETS)) {
						return
					}
					if (window.getSelection()?.isCollapsed === false) {
						return
					}
					const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
					if (!coords) {
						return
					}
					const decision = decideDocumentReviewClick(coords.pos, latest.blocks, latest.highlights)
					if (decision.kind !== 'ignore') {
						Queue.offerUnsafe(queue, decision)
					}
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => node.addEventListener('click', onClick)),
					() => Effect.sync(() => node.removeEventListener('click', onClick)),
				)
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						latest = next
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

export const ArtifactCommentDocumentLayerProps = Schema.Struct({
	editor: opaque<Editor | null>(),
	blocks: opaque<NavigableBlock[]>(),
	threads: opaque<ProjectedCommentThread[]>(),
	highlights: opaque<CommentHighlightRange[]>(),
})

const ArtifactCommentDocumentLayerMessage = UiSchema.TaggedEnum({
	RequestedActivateThread: { rootId: Schema.String },
	RequestedComposeBlock: { block: opaque<NavigableBlock>() },
	HoveredThread: { rootId: Schema.NullOr(Schema.String) },
})

// `activateThread` always asks for `reveal: 'rail'` here, as React's layer did.
export const ArtifactCommentDocumentLayerEvents = UiSchema.TaggedEnum({
	RequestedActivateThread: { rootId: Schema.String, reveal: Schema.Literals(['rail', 'document']) },
	RequestedComposeBlock: { block: opaque<NavigableBlock>() },
	HoveredThread: { rootId: Schema.NullOr(Schema.String) },
})

const activateFirst = (rootCommentIds: ReadonlyArray<string>) => {
	const rootId = rootCommentIds[0]
	return rootId ? ArtifactCommentDocumentLayerMessage.RequestedActivateThread({ rootId }) : undefined
}

// The comment layer over the rendered document: rails, approximate markers and the gutter, with the document in the
// `document` slot (React's `children`). `ArtifactCommentDocumentLayer(h, { props, onEmit: { RequestedActivateThread:
// ({ rootId, reveal }) => msg, RequestedComposeBlock: ({ block }) => msg, HoveredThread: ({ rootId }) => msg }, slots: { document } })`.
export const ArtifactCommentDocumentLayer = Html.component({
	name: 'ArtifactCommentDocumentLayer',
	props: ArtifactCommentDocumentLayerProps,
	model: Schema.Struct({}),
	message: ArtifactCommentDocumentLayerMessage,
	events: ArtifactCommentDocumentLayerEvents,
	slots: ['document'],
}).make({
	init: () => ({}),
	update: {
		RequestedActivateThread: ($, { rootId }) =>
			$.emit(ArtifactCommentDocumentLayerEvents.RequestedActivateThread({ rootId, reveal: 'rail' })),
		RequestedComposeBlock: ($, { block }) =>
			$.emit(ArtifactCommentDocumentLayerEvents.RequestedComposeBlock({ block })),
		HoveredThread: ($, { rootId }) => $.emit(ArtifactCommentDocumentLayerEvents.HoveredThread({ rootId })),
	},
	view: (h) => {
		const { editor, blocks, threads, highlights } = h.props
		const { gutterItems, railRanges, approximateMarkers } = deriveDocumentReviewFacts(
			threads,
			blocks,
			EMPTY_ACTIVE_ROOT_IDS,
		)
		return h.div
			.class('artifact-viewer-v2-comment-layer')
			.onMount(
				DecideDocumentClick({ editor, blocks, highlights }).pipe(
					Mount.map((decision) =>
						decision.kind === 'activate'
							? ArtifactCommentDocumentLayerMessage.RequestedActivateThread({
									rootId: decision.rootCommentId,
								})
							: ArtifactCommentDocumentLayerMessage.RequestedComposeBlock({ block: decision.block }),
					),
				),
			)
			.children(
				h.slots.document,
				CommentRangeRailOverlayV2(h, { props: { editor, ranges: railRanges } }),
				CommentApproximateMarkerOverlayV2(h, {
					props: { editor, markers: approximateMarkers },
					onEmit: { ClickedMarker: ({ rootCommentIds }) => activateFirst(rootCommentIds) },
				}),
				CommentGutterOverlayV2(h, {
					props: { editor, items: gutterItems },
					onEmit: {
						HoveredItem: ({ rootCommentIds }) =>
							ArtifactCommentDocumentLayerMessage.HoveredThread({ rootId: rootCommentIds[0] ?? null }),
						UnhoveredItem: () => ArtifactCommentDocumentLayerMessage.HoveredThread({ rootId: null }),
						ClickedItem: ({ rootCommentIds }) => activateFirst(rootCommentIds),
					},
				}),
			)
	},
})
