import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from '@humanlayer/ui/components/item.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema } from 'effect'
import { ChevronRight, UserPlus } from 'lucide'

import { hrefOf, navigate, readRouter } from '@/effect-ui/router.ui'

export const CreateOrganizationLinkProps = Schema.Struct({
	compact: Schema.optional(Schema.Boolean),
	className: Schema.optional(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
})

const CreateOrganizationLinkMessage = UiSchema.TaggedEnum({
	ClickedLink: {},
	HoveredLink: {},
	FocusedLink: {},
})

// `<Link to="/auth/organizations/create">`'s click: an in-app navigation.
const GoToCreateOrganization = Command.make('app/organizations/GoToCreateOrganization', {}, () =>
	navigate({ to: '/auth/organizations/create' }).pipe(Effect.as(Component.noop)),
)

// `<Link preload="intent">`: load the target route when the pointer or focus arrives.
const PreloadCreateOrganization = Command.make('app/organizations/PreloadCreateOrganization', {}, () =>
	Effect.promise(() =>
		readRouter()
			.preloadRoute({ to: '/auth/organizations/create' })
			.then(
				() => undefined,
				() => undefined,
			),
	).pipe(Effect.as(Component.noop)),
)

export const CreateOrganizationLink = Html.component({
	name: 'CreateOrganizationLink',
	props: CreateOrganizationLinkProps,
	model: Schema.Null,
	message: CreateOrganizationLinkMessage,
}).make({
	init: () => null,
	update: {
		ClickedLink: ($) => $.run(GoToCreateOrganization.make()),
		HoveredLink: ($) => $.run(PreloadCreateOrganization.make()),
		FocusedLink: ($) => $.run(PreloadCreateOrganization.make()),
	},
	view: (h) => {
		const { compact, className, disabled } = h.props
		return Item(h, {
			variant: 'outline',
			size: 'sm',
			class: cn(className, disabled && 'opacity-50 pointer-events-none'),
			element: h.a.attr('href', hrefOf({ to: '/auth/organizations/create' })),
		})
			.on(
				'click',
				({ button, ctrl, meta, shift, alt }) =>
					button === 0 && !ctrl && !meta && !shift && !alt
						? CreateOrganizationLinkMessage.ClickedLink()
						: undefined,
				{ preventDefault: true },
			)
			.on('mouseenter', CreateOrganizationLinkMessage.HoveredLink())
			.on('focus', CreateOrganizationLinkMessage.FocusedLink())
			.children(
				ItemMedia(h).children(Icon(h, 'UserPlus', UserPlus, { class: 'size-5' })),
				ItemContent(h).children(
					ItemTitle(h, { class: 'uppercase' }).children(compact ? 'Create' : 'Create an Organization'),
				),
				ItemActions(h).children(Icon(h, 'ChevronRight', ChevronRight, { class: 'size-4' })),
			)
	},
})
