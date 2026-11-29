import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import type { NavigateOptions, RegisteredRouter } from '@tanstack/react-router'
import { Effect, Schema, Stream } from 'effect'
import { FileQuestion } from 'lucide'

import { hrefOf, navigate, readRouter, routerStateStream } from '@/effect-ui/router.ui'

import { OrganizationSwitcher } from './OrganizationSwitcher.ui'

export const ResourceNotFoundProps = Schema.Struct({
	title: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
	showOrganizationSwitcher: Schema.optional(Schema.Boolean),
	backTo: Schema.optional(Schema.Struct({ label: Schema.String, path: Schema.String })),
})

const ResourceNotFoundMessage = UiSchema.TaggedEnum({
	ChangedBackToActive: { active: Schema.Boolean },
	RequestedOpenOrganizationSwitcher: {},
	RequestedCloseOrganizationSwitcher: {},
	ClickedBackTo: {},
	PreloadedBackTo: {},
})

// SAFETY: `backTo.path` is a router path, which `<Link to>` took as a plain string.
const linkOf = (path: string) => ({ to: path }) as NavigateOptions<RegisteredRouter>

// `<Link to={backTo.path}>`'s click: an in-app navigation.
const GoBack = Command.make('app/resource-not-found/GoBack', { args: { path: Schema.String } }, ({ path }) =>
	navigate(linkOf(path)).pipe(Effect.as(Component.noop)),
)

// The router's `defaultPreload: 'intent'` on a `<Link>`: load the target route when the pointer or focus arrives.
const PreloadBack = Command.make('app/resource-not-found/PreloadBack', { args: { path: Schema.String } }, ({ path }) =>
	Effect.promise(() =>
		readRouter()
			.preloadRoute({ to: path })
			.then(
				() => undefined,
				() => undefined,
			),
	).pipe(Effect.as(Component.noop)),
)

const withoutTrailingSlash = (pathname: string) =>
	pathname.endsWith('/') && pathname !== '/' ? pathname.slice(0, -1) : pathname

// The router's partial deep equality: every defined key of `next` is in `current`, equal.
const partiallyEqual = (current: unknown, next: unknown): boolean => {
	if (Array.isArray(next)) {
		return (
			Array.isArray(current) &&
			current.length === next.length &&
			next.every((item, i) => partiallyEqual(current[i], item))
		)
	}
	if (typeof next === 'object' && next !== null) {
		if (typeof current !== 'object' || current === null) {
			return false
		}
		const currentEntries = new Map(Object.entries(current))
		return Object.entries(next).every(
			([key, value]) => value === undefined || partiallyEqual(currentEntries.get(key), value),
		)
	}
	return current === next
}

// What a `<Link>` marks as active (its `activeOptions` defaults): the path is a prefix of the location's, the search a subset.
const isLinkActive = (path: string): Stream.Stream<boolean> =>
	routerStateStream((state) => {
		const next = readRouter().buildLocation({ to: path })
		const currentSegments = withoutTrailingSlash(state.location.pathname).split('/')
		const nextSegments = withoutTrailingSlash(next.pathname).split('/')
		return (
			nextSegments.every((segment, i) => segment === currentSegments[i]) &&
			partiallyEqual(state.location.search, next.search)
		)
	})

// The not-found card of a detail page: the title, what may have happened, the organization switcher and a way back.
// Draw it as `ResourceNotFound(h, { props: { title?, description?, showOrganizationSwitcher?, backTo?: { label, path } } })`.
export const ResourceNotFound = Html.component({
	name: 'ResourceNotFound',
	props: ResourceNotFoundProps,
	model: Schema.Struct({ isOrgSwitcherOpen: Schema.Boolean, backToActive: Schema.Boolean }),
	message: ResourceNotFoundMessage,
}).make({
	init: ($) => $.set({ isOrgSwitcherOpen: false, backToActive: false }),
	update: {
		ChangedBackToActive: ($, { active }) => $.evolve({ backToActive: active }),
		RequestedOpenOrganizationSwitcher: ($) => $.evolve({ isOrgSwitcherOpen: true }),
		RequestedCloseOrganizationSwitcher: ($) => $.evolve({ isOrgSwitcherOpen: false }),
		ClickedBackTo: ($) =>
			$.props.backTo === undefined ? $.model : $.evolve({}).run(GoBack.make({ path: $.props.backTo.path })),
		PreloadedBackTo: ($) =>
			$.props.backTo === undefined ? $.model : $.evolve({}).run(PreloadBack.make({ path: $.props.backTo.path })),
	},
	subscriptions: ({ props }) => {
		const backToPath = props.backTo?.path
		return [
			backToPath !== undefined &&
				Subscription.make('back-to-active', [backToPath], ([path]) =>
					isLinkActive(path).pipe(
						Stream.map((active) => ResourceNotFoundMessage.ChangedBackToActive({ active })),
					),
				),
		]
	},
	view: (h, model) => {
		const {
			title = 'Resource Not Found',
			description = 'This resource may be in a different organization.',
			showOrganizationSwitcher = true,
			backTo,
		} = h.props

		return h.div.class('flex items-center justify-center h-full').children(
			Card(h, { class: 'p-8 text-center max-w-md' }).children(
				Icon(h, 'FileQuestion', FileQuestion, { class: 'h-12 w-12 mx-auto text-muted-foreground mb-4' }),
				h.h2.class('font-mono uppercase tracking-wider mb-2').children(title),
				h.p.class('text-sm text-muted-foreground mb-6').children(description),
				h.div.class('flex flex-col gap-3 items-center').children(
					showOrganizationSwitcher &&
						OrganizationSwitcher(h, {
							props: { isOpen: model.isOrgSwitcherOpen },
							onEmit: {
								RequestedOpen: () => ResourceNotFoundMessage.RequestedOpenOrganizationSwitcher(),
								RequestedClose: () => ResourceNotFoundMessage.RequestedCloseOrganizationSwitcher(),
							},
						}),
					backTo !== undefined &&
						Button(h, {
							variant: 'ghost',
							size: 'sm',
							// The router's `<Link>` adds `active` to the class of the active link.
							class: model.backToActive ? 'active' : undefined,
							element: h.a.attr('href', hrefOf(linkOf(backTo.path))),
						})
							.attr('aria-current', model.backToActive ? 'page' : undefined)
							.attr('data-status', model.backToActive ? 'active' : undefined)
							.on(
								'click',
								({ button, ctrl, meta, shift, alt }) =>
									button === 0 && !ctrl && !meta && !shift && !alt
										? ResourceNotFoundMessage.ClickedBackTo()
										: undefined,
								{ preventDefault: true },
							)
							.on('mouseenter', ResourceNotFoundMessage.PreloadedBackTo())
							.on('focus', ResourceNotFoundMessage.PreloadedBackTo())
							.children(backTo.label),
				),
			),
		)
	},
})
