import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { ChevronRight } from 'lucide'

import { hrefOf, navigate, readRouter } from '@/effect-ui/router.ui'

const LABEL_CLASS = 'font-mono text-[10px] uppercase tracking-wider'

const formatUnlistedSessions = (count: number): string =>
	`${count} more active ${count === 1 ? 'session' : 'sessions'} you cannot open`

const HostActiveSessionsMessage = UiSchema.TaggedEnum({
	ClickedSessionLink: { sessionId: Schema.String },
	HoveredSessionLink: { sessionId: Schema.String },
	FocusedSessionLink: { sessionId: Schema.String },
})

export const HostActiveSessionsProps = Schema.Struct({
	sessionCount: Schema.Number,
	// Absent when the daemon does not report which sessions it runs.
	sessions: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String }))),
})

// `<Link to="/sessions/$sessionId">`'s click: an in-app navigation.
const GoToSession = Command.make(
	'app/host-stats/GoToSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => navigate({ to: '/sessions/$sessionId', params: { sessionId } }).pipe(Effect.as(Component.noop)),
)

// `<Link preload="intent">`: load the target route's code and data when the pointer or focus arrives.
const PreloadSession = Command.make(
	'app/host-stats/PreloadSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.promise(() =>
			readRouter()
				.preloadRoute({ to: '/sessions/$sessionId', params: { sessionId } })
				.then(
					() => undefined,
					() => undefined,
				),
		).pipe(Effect.as(Component.noop)),
)

export const HostActiveSessions = Html.component({
	name: 'HostActiveSessions',
	props: HostActiveSessionsProps,
	model: Schema.Null,
	message: HostActiveSessionsMessage,
}).make({
	init: () => null,
	update: {
		ClickedSessionLink: ($, { sessionId }) => $.run(GoToSession.make({ sessionId })),
		HoveredSessionLink: ($, { sessionId }) => $.run(PreloadSession.make({ sessionId })),
		FocusedSessionLink: ($, { sessionId }) => $.run(PreloadSession.make({ sessionId })),
	},
	view: (h) => {
		const { sessionCount, sessions } = h.props
		const activeSummary = sessionCount === 0 ? 'No active sessions' : `${sessionCount} active`
		if (sessionCount === 0 || sessions === undefined) {
			return h.div
				.class('mt-3 flex items-center gap-1 text-muted-foreground')
				.children(
					h.span.attr('aria-hidden', 'true').class('size-3'),
					h.span.class(LABEL_CLASS).children('Sessions'),
					h.span.class('ml-2 font-mono text-[10px]').children(activeSummary),
				)
		}
		const unlistedCount = Math.max(0, sessionCount - sessions.length)

		return Collapsible(h, {
			props: { defaultOpen: false },
			onEmit: { Toggled: () => undefined },
			view: (collapsible) =>
				CollapsibleRoot(collapsible, h.div.class('mt-3')).children(
					CollapsibleTrigger(
						collapsible,
						h.button
							.attr('type', 'button')
							.class(
								'group/sessions flex items-center gap-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring',
							),
					).children(
						Icon(h, 'ChevronRight', ChevronRight, {
							class: 'size-3 transition-transform group-data-[state=open]/sessions:rotate-90',
						}),
						h.span.class(LABEL_CLASS).children('Sessions'),
						h.span.class('ml-2 font-mono text-[10px]').children(activeSummary),
					),
					CollapsibleContent(collapsible, h.div)?.children(
						h.ul.class('mt-1 max-h-48 overflow-y-auto pl-4 pr-2').children(
							sessions.map((session) =>
								h.li
									.key(session.id)
									.class('py-0.5 font-mono text-[11px]')
									.children(
										h.a
											.attr(
												'href',
												hrefOf({
													to: '/sessions/$sessionId',
													params: { sessionId: session.id },
												}),
											)
											.class(
												'block truncate text-[var(--terminal-accent)] no-underline outline-none hover:underline focus-visible:underline',
											)
											.on(
												'click',
												({ button, ctrl, meta, shift, alt }) =>
													button === 0 && !ctrl && !meta && !shift && !alt
														? HostActiveSessionsMessage.ClickedSessionLink({
																sessionId: session.id,
															})
														: undefined,
												{ preventDefault: true },
											)
											.on(
												'mouseenter',
												HostActiveSessionsMessage.HoveredSessionLink({ sessionId: session.id }),
											)
											.on(
												'focus',
												HostActiveSessionsMessage.FocusedSessionLink({ sessionId: session.id }),
											)
											.children(session.title),
									),
							),
						),
						unlistedCount > 0 &&
							h.p
								.class('mt-1 pl-4 font-mono text-[10px] text-muted-foreground')
								.children(formatUnlistedSessions(unlistedCount)),
					),
				),
		})
	},
})
