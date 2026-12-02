import { Command, Component, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { hrefOf, navigate, pathParamStream, readRouter } from '@/effect-ui/router.ui'
import { buildDesktopDeepLink } from '@/lib/deep-link'

const DeepSessionMessage = UiSchema.TaggedEnum({
	ChangedSessionId: { sessionId: Schema.String },
	// `sessionData?.[0]`: whether the session row exists, and its `task_id`.
	ChangedSession: { found: Schema.Boolean, taskId: Schema.NullOr(Schema.String) },
	// The 2 second fallback timeout fired.
	FinishedAttempt: {},
	ClickedInstall: {},
	PreloadedInstall: {},
})

// `navigate({ to: '/tasks/$taskId/artifacts', params: { taskId } })`.
const GoToTask = Command.make('cloud/deep-session/GoToTask', { args: { taskId: Schema.String } }, ({ taskId }) =>
	navigate({ to: '/tasks/$taskId/artifacts', params: { taskId } }).pipe(Effect.as(Component.noop)),
)

// `<Link to="/install">`'s click: an in-app navigation.
const GoToInstall = Command.make('cloud/deep-session/GoToInstall', { args: {} }, () =>
	navigate({ to: '/install' }).pipe(Effect.as(Component.noop)),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the target route when the pointer or focus arrives.
const PreloadInstall = Command.make('cloud/deep-session/PreloadInstall', { args: {} }, () =>
	Effect.promise(() =>
		readRouter()
			.preloadRoute({ to: '/install' })
			.then(
				() => undefined,
				() => undefined,
			),
	).pipe(Effect.as(Component.noop)),
)

const sessionIdOf = (value: unknown) => (typeof value === 'string' ? value : '')

// The mount effect: hand off to the desktop app through `location.href` (the browser ignores a protocol nothing
// handles), then wait 2 seconds for the fallback. Cancelled with the Subscription, as the effect's cleanup was.
const attemptDeepLinkStream = (sessionId: string) =>
	Stream.fromEffect(
		Effect.sync(() => {
			window.location.href = buildDesktopDeepLink(`/sessions/${sessionId}`)
		}).pipe(Effect.andThen(Effect.sleep('2 seconds')), Effect.as(DeepSessionMessage.FinishedAttempt())),
	)

const cardView = <Msg>(h: Html.H<Msg>) => Card(h, { class: 'p-8 text-center max-w-md' })

// The deep link page of a session: tries the desktop app, then falls back to the session's task in the browser.
// Draw it as `DeepSessionsSessionIdRoute(h, { props: {} })`.
export const DeepSessionsSessionIdRoute = Html.component({
	name: 'DeepSessionsSessionIdRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		sessionId: Schema.String,
		// The id the deep link attempt was made for: the mount effect ran once, with the id of its first render.
		attemptedSessionId: Schema.String,
		isAttemptingDeepLink: Schema.Boolean,
		sessionFound: Schema.Boolean,
		taskId: Schema.NullOr(Schema.String),
	}),
	message: DeepSessionMessage,
	restore: false,
}).make({
	init: () => {
		const sessionId = sessionIdOf(
			(readRouter().state.matches.at(-1)?.params as Record<string, unknown> | undefined)?.sessionId,
		)
		return {
			sessionId,
			attemptedSessionId: sessionId,
			isAttemptingDeepLink: true,
			sessionFound: false,
			taskId: null,
		}
	},
	update: {
		ChangedSessionId: ($, { sessionId }) => $.evolve({ sessionId }),
		ChangedSession: ($, { found, taskId }) => $.evolve({ sessionFound: found, taskId }),
		FinishedAttempt: ($) => {
			const finished = $.evolve({ isAttemptingDeepLink: false })
			// Session data not loaded yet: the "Session Not Found" fallback shows instead.
			return $.model.taskId ? finished.run(GoToTask.make({ taskId: $.model.taskId })) : finished
		},
		ClickedInstall: ($) => $.evolve({}).run(GoToInstall.make({})),
		PreloadedInstall: ($) => $.evolve({}).run(PreloadInstall.make({})),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'deep-session-id',
			pathParamStream('sessionId').pipe(
				Stream.filter((sessionId): sessionId is string => typeof sessionId === 'string'),
				Stream.map((sessionId) => DeepSessionMessage.ChangedSessionId({ sessionId })),
			),
		),
		Subscription.make('deep-session-attempt', [model.attemptedSessionId], ([sessionId]) =>
			attemptDeepLinkStream(sessionId),
		),
		Subscription.make('deep-session-row', [model.sessionId], ([sessionId]) =>
			syncLiveQueryStream((q, sync) =>
				q
					.from({ sessions: sync.sessionsCollection })
					.where(({ sessions }) => eq(sessions.id, sessionId))
					.select(({ sessions }) => ({ task_id: sessions.task_id })),
			).pipe(
				Stream.map((read) => {
					const session = read.data?.[0]
					return DeepSessionMessage.ChangedSession({
						found: session !== undefined,
						taskId: session?.task_id ? session.task_id : null,
					})
				}),
			),
		),
	],
	view: (h, model) => {
		if (model.isAttemptingDeepLink) {
			return h.div.class('flex items-center justify-center h-full').children(
				cardView(h).children(
					SyncGridAnimation(h, {
						variant: 'snake',
						speed: 120,
						class: 'w-12 mx-auto text-muted-foreground mb-4',
					}),
					h.h2.class('font-mono uppercase tracking-wider mb-2').children('Opening in HumanLayer...'),
					h.p
						.class('text-sm text-muted-foreground')
						.children(
							"If the app doesn't open, you'll be redirected to view this session's task in the browser.",
						),
				),
			)
		}

		if (!model.sessionFound) {
			return h.div.class('flex items-center justify-center h-full').children(
				cardView(h).children(
					h.h2.class('font-mono uppercase tracking-wider mb-2').children('Session Not Found'),
					h.p
						.class('text-sm text-muted-foreground mb-6')
						.children('This session may not exist or may be in a different organization.'),
					Button(h, { variant: 'outline', element: h.a.attr('href', hrefOf({ to: '/install' })) })
						.on(
							'click',
							({ button, ctrl, meta, shift, alt }) =>
								button === 0 && !ctrl && !meta && !shift && !alt
									? DeepSessionMessage.ClickedInstall()
									: undefined,
							{ preventDefault: true },
						)
						.on('mouseenter', DeepSessionMessage.PreloadedInstall())
						.on('focus', DeepSessionMessage.PreloadedInstall())
						.children('Install HumanLayer'),
				),
			)
		}

		// Transient: the component unmounts as soon as the navigation lands.
		return View.text('')
	},
})
