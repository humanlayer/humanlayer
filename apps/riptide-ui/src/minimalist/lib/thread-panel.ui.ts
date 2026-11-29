import { Component, Mount } from '@effect/ui'
import type { Task } from '@humanlayer/db/tables/tasks'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq, queryOnce } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { navigate, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { canReview } from '@/minimalist/lib/data'
import type { EventRow } from '@/minimalist/lib/transcript'

import {
	freshWork,
	linkRequest,
	type PanelFocus,
	type PanelRequest,
	type PanelTab,
	relink,
	scrollOnce,
} from './thread-panel'

type LinkSearch = Parameters<typeof linkRequest>[0]

// `useThreadPanel(events, artifacts, task)` as plain state functions. The component that called the hook keeps a
// `ThreadPanelState` in its Model (`panel: ThreadPanelState`, initially `initialThreadPanel(openedAt, panelOpen)` with
// `openedAt` the time the thread opened, passed in as a prop) and the router's link as another field, from:
//   Subscription.make('panel-route', threadPanelRouteStream().pipe(Stream.map((route) => ChangedPanelRoute({ route }))))
// The hook's "adjust state while rendering" parts (a new link asks for its tab, a panel that was open and closed counts as
// dismissed) are `syncThreadPanel`: call it in `update` for every message that changes one of its inputs (the route, the
// artifacts, the task, `panelOpen` from the `UiProvider` in `./ui-state.ui`) and keep the result in the Model.
// `threadPanelOf` applies the same step to what it is given, so the view is right before the Model has caught up.
//   const { show, preferred, request } = threadPanelOf(model.panel, { events, artifacts, task, panelOpen, route })
// `open(tab, file)` is `openThreadPanel`; `toggle()` is `toggleThreadPanel`, whose `togglePanel` flag is `$.send(UiProvider, UiStateMessage.ToggledPanel())`.
export const ThreadPanelState = Schema.Struct({
	openedAt: Schema.Number,
	request: Schema.NullOr(opaque<PanelRequest>()),
	dismissed: Schema.Boolean,
	seenLink: Schema.NullOr(Schema.String),
	seenAgain: Schema.NullOr(Schema.Number),
	wasOpen: Schema.Boolean,
})
export type ThreadPanelState = typeof ThreadPanelState.Type

export type ThreadPanelRoute = { readonly search: LinkSearch; readonly again: number | null }

export const initialThreadPanel = (openedAt: number, panelOpen: boolean): ThreadPanelState => ({
	openedAt,
	request: null,
	dismissed: false,
	seenLink: null,
	seenAgain: null,
	wasOpen: panelOpen,
})

// `useSearch({ strict: false })` and `useLocation({ select: (location) => location.state.relink })` together.
export const threadPanelRouteStream = (): Stream.Stream<ThreadPanelRoute> =>
	Stream.zipLatestAll(
		routerStateStream((state) => state.location.search),
		routerStateStream((state) => (state.location.state as { relink?: number }).relink ?? null),
	).pipe(
		Stream.map(([search, again]) => ({
			// SAFETY: the router parsed the search against the routes' `validateSearch`, and `linkRequest` reads only optional string params.
			search: search as LinkSearch,
			again,
		})),
	)

type SyncInput = {
	readonly route: ThreadPanelRoute
	readonly artifacts: readonly TaskArtifact[]
	readonly task: Task | null
	readonly panelOpen: boolean
}

// ?artifactId=… (a link or the palette) asks for that document, with ?commentId=… a thread in it, and
// ?diffCommentId=… or ?diffFileId=… for Review, once per change; closing the panel dismisses it for this visit.
export const syncThreadPanel = (state: ThreadPanelState, input: SyncInput): ThreadPanelState => {
	const reviewable = input.task !== null && canReview(input.task)
	const link = linkRequest(input.route.search, input.artifacts, reviewable)
	const linkKey = link ? [link.tab, link.file, link.comment].join('|') : null
	const { again } = input.route
	let next = state
	if (linkKey !== next.seenLink || (again !== null && again !== next.seenAgain)) {
		next = { ...next, seenLink: linkKey, seenAgain: again }
		if (link) {
			next = { ...next, request: link, dismissed: false }
		}
	}
	if (next.wasOpen !== input.panelOpen) {
		next = { ...next, wasOpen: input.panelOpen, dismissed: input.panelOpen ? next.dismissed : true }
	}
	return next
}

// What the hook returned, besides its two actions; `state` is what to keep in the Model.
export const threadPanelOf = (state: ThreadPanelState, input: SyncInput & { readonly events: readonly EventRow[] }) => {
	const synced = syncThreadPanel(state, input)
	const reviewable = input.task !== null && canReview(input.task)
	const preferred = freshWork(input.events, input.artifacts, synced.openedAt, reviewable)
	const show =
		input.task !== null && (input.panelOpen || ((synced.request?.tab ?? preferred) !== null && !synced.dismissed))
	return { state: synced, show, preferred, request: synced.request }
}

// `open(tab, file)`.
export const openThreadPanel = (state: ThreadPanelState, tab: PanelTab, file?: string): ThreadPanelState => ({
	...state,
	request: { tab, file },
	dismissed: false,
})

// `toggle()`: closes the panel the user opened, or dismisses the one that opened itself, or opens it. `togglePanel` says
// the `UiProvider` must toggle.
export const toggleThreadPanel = (
	state: ThreadPanelState,
	input: { readonly panelOpen: boolean; readonly show: boolean },
): { readonly state: ThreadPanelState; readonly togglePanel: boolean } => {
	if (input.panelOpen || !input.show) {
		return { state, togglePanel: true }
	}
	return { state: { ...state, dismissed: true }, togglePanel: false }
}

const sessionHere = async (taskId: string): Promise<string | undefined> => {
	const here = readRouter().state.location
	if (here.pathname === `/tasks/${taskId}`) {
		return (here.search as { session?: string }).session
	}
	const open = /^\/sessions\/([^/]+)\/?$/.exec(here.pathname)?.[1]
	const sync = readBridge(SyncBridge)
	if (!open || sync === null) {
		return undefined
	}
	const session = await queryOnce((q) =>
		q
			.from({ session: sync.sessionsCollection })
			.where(({ session }) => eq(session.id, open))
			.findOne(),
	)
	return session?.task_id === taskId ? open : undefined
}

// `useOpenInTask()(taskId, search)` for a Command body: open a task on a document, a document comment or a diff comment,
// in its side panel. When you're already reading that task, you stay on the session you're in.
export const openInTaskEffect = (
	taskId: string,
	search: { artifactId?: string; commentId?: string; diffCommentId?: string },
): Effect.Effect<void> =>
	Effect.promise(() => sessionHere(taskId)).pipe(
		Effect.flatMap((session) =>
			Effect.sync(relink).pipe(
				Effect.flatMap((state) =>
					navigate({ to: '/tasks/$taskId', params: { taskId }, search: { ...search, session }, state }),
				),
			),
		),
	)

const ScrollBlock = Schema.Literals(['start', 'center', 'end', 'nearest'])

// `ref={scrollOnce(request, block)}`: scrolls the element into view once per request, however often it mounts again
// (`scrollOnce` in `./thread-panel` keeps the record, one copy). A new request scrolls again without a new mount, as the ref's
// changing identity did.
//   h.div.onMount(ScrollOnce({ request, block: 'center' }))
export const ScrollOnce = Mount.makeStream(
	'ScrollOnce',
	{ args: { request: opaque<PanelFocus | null | undefined>(), block: ScrollBlock } },
	(node: HTMLElement, _args, changes) =>
		Stream.callback<Component.Noop>(
			Effect.fnUntraced(function* () {
				yield* Stream.runForEach(changes, ({ request, block }) =>
					Effect.sync(() => scrollOnce(request, block)(node)),
				).pipe(Effect.forkScoped)
			}),
		),
)
