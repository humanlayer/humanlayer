import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { CompanyLogo } from '@humanlayer/ui/components/company-logo.ui'
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from '@humanlayer/ui/components/item.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { Building2 } from 'lucide'

export const InvitationListItemProps = Schema.Struct({
	invitation: Schema.Struct({
		id: Schema.String,
		token: Schema.String,
		organization: Schema.optional(
			Schema.NullOr(
				Schema.Struct({
					name: Schema.optional(Schema.String),
					domains: Schema.optional(Schema.Array(Schema.String)),
				}),
			),
		),
	}),
	isAccepting: Schema.optional(Schema.Boolean),
	disabled: Schema.optional(Schema.Boolean),
})

export const InvitationListItemEvents = UiSchema.TaggedEnum({
	RequestedAccept: { token: Schema.String },
})

const InvitationListItemMessage = UiSchema.TaggedEnum({
	ClickedAccept: {},
})

export const InvitationListItem = Html.component({
	name: 'InvitationListItem',
	props: InvitationListItemProps,
	model: Schema.Null,
	message: InvitationListItemMessage,
	events: InvitationListItemEvents,
}).make({
	init: () => null,
	update: {
		ClickedAccept: ($) => $.emit(InvitationListItemEvents.RequestedAccept({ token: $.props.invitation.token })),
	},
	view: (h) => {
		const { invitation, isAccepting, disabled } = h.props
		const domain = invitation.organization?.domains?.[0]
		return Item(h, { variant: 'outline', size: 'sm', class: cn('relative', disabled && 'opacity-50') }).children(
			ItemMedia(h).children(
				domain
					? CompanyLogo(h, { domain, class: 'size-5' })
					: Icon(h, 'Building2', Building2, { class: 'size-5' }),
			),
			ItemContent(h).children(ItemTitle(h).children(invitation.organization?.name || 'Unknown Organization')),
			ItemActions(h).children(
				Button(h, { size: 'sm' })
					.disabled(isAccepting === true || disabled === true)
					.on('click', InvitationListItemMessage.ClickedAccept())
					.children(
						isAccepting ? SyncGridAnimation(h, { variant: 'snake', size: 'sm', speed: 120 }) : 'Accept',
					),
			),
		)
	},
})
