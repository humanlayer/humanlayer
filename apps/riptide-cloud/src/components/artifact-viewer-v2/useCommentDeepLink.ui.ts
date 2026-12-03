import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	decideCommentDeepLink,
	type CommentThreadBucket,
	type ProjectedCommentThread,
} from '@humanlayer/ui/artifact-viewer-v2'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { navigate, pathParamStream, readRouter, searchParamStream } from '@/effect-ui/router.ui'

/** Route-driven one-shot reveal the rail applies; `nonce` identity re-applies. */
export interface RailDeepLinkReveal {
	rootId: string
	replyId: string | null
	/** The target's completion bucket; the rail switches filters only when needed. */
	visibility: CommentThreadBucket
	nonce: number
}

// `useCommentDeepLink({ artifactId })` without React. Its `useState` is `CommentDeepLinkState`, one value in the consumer's
// Model; each callback of the hook is the transition or Effect of the same name below:
//   railReveal / railOpenRequested: read from the state
//   applyRailReveal(reveal)    -> $.evolve(applyRailReveal(state, reveal))   (sets the reveal and `railOpenRequested`)
//   clearRailReveal()          -> clearRailReveal(state)
//   requestRailOpen()          -> requestRailOpen(state)
//   clearRailOpenRequest()     -> clearRailOpenRequest(state)
//   copyThreadLink(rootId)     -> a Command body: copyCommentThreadLink({ artifactId, rootId })
export interface CommentDeepLinkState {
	readonly railReveal: RailDeepLinkReveal | null
	readonly nextNonce: number
	readonly railOpenRequested: boolean
}

export const initialCommentDeepLinkState: CommentDeepLinkState = {
	railReveal: null,
	nextNonce: 1,
	railOpenRequested: false,
}

// Stores a rail reveal with a monotonic identity.
export const applyRailReveal = (
	state: CommentDeepLinkState,
	reveal: Omit<RailDeepLinkReveal, 'nonce'>,
): CommentDeepLinkState => ({
	railReveal: { ...reveal, nonce: state.nextNonce },
	nextNonce: state.nextNonce + 1,
	railOpenRequested: true,
})

export const clearRailReveal = (state: CommentDeepLinkState): CommentDeepLinkState => ({ ...state, railReveal: null })

export const clearRailOpenRequest = (state: CommentDeepLinkState): CommentDeepLinkState => ({
	...state,
	railOpenRequested: false,
})

export const requestRailOpen = (state: CommentDeepLinkState): CommentDeepLinkState => ({
	...state,
	railOpenRequested: true,
})

// Copy a root thread's deep link to the canonical authenticated artifact route, so the target reveals whichever surface hosted the copy.
export const copyCommentThreadLink = ({
	artifactId,
	rootId,
}: {
	readonly artifactId: string
	readonly rootId: string
}): Effect.Effect<void> =>
	Effect.gen(function* () {
		const url = yield* Effect.sync(() => {
			const location = readRouter().buildLocation({
				to: '/artifacts/$artifactId',
				params: { artifactId },
				search: (previous: Record<string, unknown>) => ({ ...previous, comment: rootId }),
			})
			return `${window.location.origin}${location.href}`
		})
		yield* Effect.tryPromise(() => navigator.clipboard.writeText(url)).pipe(
			Effect.match({
				onSuccess: () => {
					toast.success('Comment link copied', { duration: 3000, closeButton: true })
				},
				onFailure: () => {
					toast.error('Failed to copy comment link', { duration: 5000, closeButton: true })
				},
			}),
		)
	})

// What the route applier asks of its owner; the owner does what the matching callback of `CommentDeepLinkRouteApplier` did.
const Requests = {
	RequestedViewMode: { mode: opaque<ArtifactViewMode>() },
	RequestedOpenCommentRail: {},
	RequestedRailReveal: {
		rootId: Schema.String,
		replyId: Schema.NullOr(Schema.String),
		visibility: opaque<CommentThreadBucket>(),
	},
	RequestedRailOpen: {},
	RequestedRevealInDocument: { rootId: Schema.String },
}

export const CommentDeepLinkRouteApplierEvents = UiSchema.TaggedEnum(Requests)

const CommentDeepLinkRouteApplierMessage = UiSchema.TaggedEnum({
	ChangedRouteArtifactId: { value: Schema.NullOr(Schema.String) },
	ChangedCommentParam: { value: Schema.NullOr(Schema.String) },
	...Requests,
})
type CommentDeepLinkRouteApplierMessage = typeof CommentDeepLinkRouteApplierMessage.Type

// SAFETY: the router parses the search string into an object whose values are any JSON value.
const searchParamOf = (name: string) => (readRouter().state.location.search as Readonly<Record<string, unknown>>)[name]

// SAFETY: the router types a match's params as a loose record; the artifact route's `artifactId` is a string.
const routeArtifactIdOf = () =>
	(readRouter().state.matches.at(-1)?.params as Readonly<Record<string, string>> | undefined)?.artifactId

const stringOrNull = (value: unknown) => (typeof value === 'string' ? value : null)

const nextFrame = Effect.callback<void>((resume) => {
	const frame = requestAnimationFrame(() => resume(Effect.void))
	return Effect.sync(() => cancelAnimationFrame(frame))
})

// The route's `comment` param is consumed once the reveal ran, so ordinary navigation never repeats it.
const consumeCommentParam = navigate({
	to: '.',
	replace: true,
	search: (previous: Record<string, unknown>) => ({ ...previous, comment: undefined }),
})

const warn = (message: string) =>
	Effect.sync(() => {
		toast.warning(message, { duration: 5000, closeButton: true })
	})

// The worker's effect, run once per `${artifactId}:${comment}`: `emit` is each callback it called, in order. A frame wait is
// cancelled with the program, as React's cleanup cancelled the frames.
const deepLinkProgram = (
	commentParam: string,
	viewMode: ArtifactViewMode,
	threads: ProjectedCommentThread[],
	resolvedThreads: ProjectedCommentThread[],
	emit: (message: CommentDeepLinkRouteApplierMessage) => void,
) =>
	Effect.gen(function* () {
		const decision = decideCommentDeepLink(commentParam, { threads, resolvedThreads })
		if (decision.status === 'unavailable') {
			emit(CommentDeepLinkRouteApplierMessage.RequestedRailOpen())
			emit(CommentDeepLinkRouteApplierMessage.RequestedOpenCommentRail())
			yield* warn("Couldn't find that comment.")
			yield* nextFrame
			yield* nextFrame
			yield* consumeCommentParam
			return
		}
		if (viewMode !== decision.requiredMode) {
			emit(CommentDeepLinkRouteApplierMessage.RequestedViewMode({ mode: decision.requiredMode }))
		}
		emit(CommentDeepLinkRouteApplierMessage.RequestedOpenCommentRail())
		emit(
			CommentDeepLinkRouteApplierMessage.RequestedRailReveal({
				rootId: decision.rootId,
				replyId: decision.replyId,
				visibility: decision.visibility,
			}),
		)
		if (decision.scrollTarget === 'document') {
			yield* nextFrame
			yield* nextFrame
			emit(CommentDeepLinkRouteApplierMessage.RequestedRevealInDocument({ rootId: decision.rootId }))
			yield* consumeCommentParam
			return
		}
		if (decision.threadState === 'outdated') {
			yield* warn("The text this comment was on changed. It's marked Outdated in the comments.")
		}
		yield* consumeCommentParam
	})

const deepLinkStream = (
	commentParam: string,
	viewMode: ArtifactViewMode,
	threads: ProjectedCommentThread[],
	resolvedThreads: ProjectedCommentThread[],
) =>
	Stream.callback<CommentDeepLinkRouteApplierMessage>(
		Effect.fnUntraced(function* (queue) {
			yield* deepLinkProgram(commentParam, viewMode, threads, resolvedThreads, (message) => {
				Queue.offerUnsafe(queue, message)
			}).pipe(Effect.forkScoped)
		}),
	)

// Route-driven reveal of a V2 comment deep link. Reads the `comment` search param on the authenticated `/artifacts/$artifactId`
// route, applies the shared pure reveal decision ONCE against the controller's current projection, and then consumes the param
// (replace navigation). Unavailable ids (deleted, unknown, unauthorized) report one generic message without displacing the
// viewer or leaking comment data. A comment param that is not a string is treated as absent.
// Draw it as `CommentDeepLinkRouteApplier(h, { props, onEmit })`; it draws nothing. The owner maps the events to the hook's
// callbacks: RequestedViewMode -> onViewModeChange, RequestedOpenCommentRail -> openCommentRail, RequestedRailReveal ->
// applyRailReveal, RequestedRailOpen -> requestRailOpen, RequestedRevealInDocument -> revealInDocument.
export const CommentDeepLinkRouteApplier = Html.component({
	name: 'CommentDeepLinkRouteApplier',
	props: Schema.Struct({
		artifactId: Schema.String,
		ready: Schema.Boolean,
		viewMode: opaque<ArtifactViewMode>(),
		threads: opaque<ProjectedCommentThread[]>(),
		resolvedThreads: opaque<ProjectedCommentThread[]>(),
	}),
	model: Schema.Struct({
		routeArtifactId: Schema.NullOr(Schema.String),
		commentParam: Schema.NullOr(Schema.String),
	}),
	message: CommentDeepLinkRouteApplierMessage,
	events: CommentDeepLinkRouteApplierEvents,
}).make({
	init: () => ({
		routeArtifactId: stringOrNull(routeArtifactIdOf()),
		commentParam: stringOrNull(searchParamOf('comment')),
	}),
	update: {
		ChangedRouteArtifactId: ($, { value }) => $.evolve({ routeArtifactId: value }),
		ChangedCommentParam: ($, { value }) => $.evolve({ commentParam: value }),
		RequestedViewMode: ($, { mode }) => $.emit(CommentDeepLinkRouteApplierEvents.RequestedViewMode({ mode })),
		RequestedOpenCommentRail: ($) => $.emit(CommentDeepLinkRouteApplierEvents.RequestedOpenCommentRail()),
		RequestedRailReveal: ($, reveal) => $.emit(CommentDeepLinkRouteApplierEvents.RequestedRailReveal(reveal)),
		RequestedRailOpen: ($) => $.emit(CommentDeepLinkRouteApplierEvents.RequestedRailOpen()),
		RequestedRevealInDocument: ($, { rootId }) =>
			$.emit(CommentDeepLinkRouteApplierEvents.RequestedRevealInDocument({ rootId })),
	},
	subscriptions: ({ model, props }) => {
		const { commentParam, routeArtifactId } = model
		const active =
			commentParam !== null && commentParam !== '' && props.ready && routeArtifactId === props.artifactId
		return [
			Subscription.make(
				'route-artifact-id',
				pathParamStream('artifactId').pipe(
					Stream.map((value) =>
						CommentDeepLinkRouteApplierMessage.ChangedRouteArtifactId({ value: stringOrNull(value) }),
					),
				),
			),
			Subscription.make(
				'comment-param',
				searchParamStream('comment').pipe(
					Stream.map((value) =>
						CommentDeepLinkRouteApplierMessage.ChangedCommentParam({ value: stringOrNull(value) }),
					),
				),
			),
			active &&
				Subscription.make('deep-link', [`${props.artifactId}:${commentParam}`], () =>
					deepLinkStream(commentParam, props.viewMode, props.threads, props.resolvedThreads),
				),
		]
	},
	view: (h) => h.text(''),
})
