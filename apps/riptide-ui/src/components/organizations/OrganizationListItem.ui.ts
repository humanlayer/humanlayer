import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CompanyLogo } from '@humanlayer/ui/components/company-logo.ui'
import { Item, ItemContent, ItemMedia, ItemTitle } from '@humanlayer/ui/components/item.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { Building2 } from 'lucide'

export const OrganizationListItemProps = Schema.Struct({
	organization: Schema.Struct({
		organizationId: Schema.String,
		organizationName: Schema.String,
		role: Schema.optional(Schema.String),
	}),
	domains: Schema.optional(Schema.Array(Schema.String)),
	isLoading: Schema.optional(Schema.Boolean),
	disabled: Schema.optional(Schema.Boolean),
})

export const OrganizationListItemEvents = UiSchema.TaggedEnum({
	RequestedSelect: { organizationId: Schema.String },
})

const OrganizationListItemMessage = UiSchema.TaggedEnum({
	ClickedItem: {},
})

export const OrganizationListItem = Html.component({
	name: 'OrganizationListItem',
	props: OrganizationListItemProps,
	model: Schema.Null,
	message: OrganizationListItemMessage,
	events: OrganizationListItemEvents,
}).make({
	init: () => null,
	update: {
		ClickedItem: ($) =>
			$.emit(OrganizationListItemEvents.RequestedSelect({ organizationId: $.props.organization.organizationId })),
	},
	view: (h) => {
		const { organization, domains, isLoading, disabled } = h.props
		const domain = domains?.[0]
		return Item(h, {
			variant: 'outline',
			size: 'sm',
			class: cn('cursor-pointer group', disabled && 'opacity-50 pointer-events-none'),
		})
			.on('click', OrganizationListItemMessage.ClickedItem())
			.children(
				ItemMedia(h).children(
					h.div
						.class('flex size-6 items-center justify-center')
						.children(
							domain
								? CompanyLogo(h, { domain })
								: Icon(h, 'Building2', Building2, { class: 'text-foreground' }),
						),
				),
				ItemContent(h, { class: 'flex flex-row items-center justify-between' }).children(
					ItemTitle(h).children(organization.organizationName),
					h.div
						.class('text-xs text-muted-foreground group-hover:text-background')
						.children(organization.role || 'member'),
				),
				isLoading && SyncGridAnimation(h, { variant: 'snake', size: 'sm', speed: 120, class: 'ml-2' }),
			)
	},
})
