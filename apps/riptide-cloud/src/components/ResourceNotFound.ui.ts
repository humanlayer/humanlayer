import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema, Stream } from 'effect'
import { FileQuestion } from 'lucide'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hrefOf, navigate, pathnameStream, readRouter } from '@/effect-ui/router.ui'

import { OrganizationSwitcher } from './OrganizationSwitcher.ui'

const ResourceNotFoundMessage = UiSchema.TaggedEnum({
	ChangedSignedIn: { signedIn: Schema.Boolean },
	ChangedBackActive: { active: Schema.Boolean },
	ClickedBack: {},
	PreloadedBack: {},
})

// `<Link to="/tasks">`'s click: an in-app navigation.
const GoBack = Command.make('cloud/resource-not-found/GoBack', { args: {} }, () =>
	navigate({ to: '/tasks' }).pipe(Effect.as(Component.noop)),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the target route when the pointer or focus arrives.
const PreloadBack = Command.make('cloud/resource-not-found/PreloadBack', { args: {} }, () =>
	Effect.promise(() =>
		readRouter()
			.preloadRoute({ to: '/tasks' })
			.then(
				() => undefined,
				() => undefined,
			),
	).pipe(Effect.as(Component.noop)),
)

const withoutTrailingSlash = (pathname: string) =>
	pathname.endsWith('/') && pathname !== '/' ? pathname.slice(0, -1) : pathname

// What a `<Link>` marks as active by default: its path is a segment prefix of the location's.
const isTasksActive = (pathname: string) => {
	const current = withoutTrailingSlash(pathname).split('/')
	return ['', 'tasks'].every((segment, i) => segment === current[i])
}

// The not-found card of an artifact page: what may have happened, the organization switcher and a way back to the tasks.
// Draw it as `ResourceNotFound(h, { key? })`.
export const ResourceNotFound = Html.component({
	name: 'ResourceNotFound',
	model: Schema.Struct({ signedIn: Schema.Boolean, backActive: Schema.Boolean }),
	message: ResourceNotFoundMessage,
}).make({
	init: () => ({ signedIn: false, backActive: false }),
	update: {
		ChangedSignedIn: ($, { signedIn }) => $.evolve({ signedIn }),
		ChangedBackActive: ($, { active }) => $.evolve({ backActive: active }),
		ClickedBack: ($) => $.evolve({}).run(GoBack.make({})),
		PreloadedBack: ($) => $.evolve({}).run(PreloadBack.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'signed-in',
			bridgeStream(AuthBridge).pipe(
				// `!isLoading && user`.
				Stream.map(({ isLoading, user }) => !isLoading && !!user),
				Stream.changes,
				Stream.map((signedIn) => ResourceNotFoundMessage.ChangedSignedIn({ signedIn })),
			),
		),
		Subscription.make(
			'back-active',
			pathnameStream().pipe(
				Stream.map(isTasksActive),
				Stream.changes,
				Stream.map((active) => ResourceNotFoundMessage.ChangedBackActive({ active })),
			),
		),
	],
	view: (h, model) =>
		h.div.class('flex items-center justify-center h-full').children(
			Card(h, { class: 'p-8 text-center max-w-md' }).children(
				Icon(h, 'FileQuestion', FileQuestion, { class: 'h-12 w-12 mx-auto text-muted-foreground mb-4' }),
				h.h2.class('font-mono uppercase tracking-wider mb-2').children('Artifact Not Found'),
				model.signedIn
					? [
							h.p
								.key('description')
								.class('text-sm text-muted-foreground mb-6')
								.children('This artifact may be in a different organization.'),
							h.div
								.key('actions')
								.class('flex flex-col gap-3 items-center')
								.children(
									OrganizationSwitcher(h, { key: 'organization-switcher' }),
									Button(h, {
										variant: 'ghost',
										size: 'sm',
										// The router's `<Link>` adds `active` to the class of the active link.
										class: model.backActive ? 'active' : undefined,
										element: h.a.attr('href', hrefOf({ to: '/tasks' })),
									})
										.attr('aria-current', model.backActive ? 'page' : undefined)
										.attr('data-status', model.backActive ? 'active' : undefined)
										.on(
											'click',
											({ button, ctrl, meta, shift, alt }) =>
												button === 0 && !ctrl && !meta && !shift && !alt
													? ResourceNotFoundMessage.ClickedBack()
													: undefined,
											{ preventDefault: true },
										)
										.on('mouseenter', ResourceNotFoundMessage.PreloadedBack())
										.on('focus', ResourceNotFoundMessage.PreloadedBack())
										.children('Back to Tasks'),
								),
						]
					: null,
			),
		),
})
