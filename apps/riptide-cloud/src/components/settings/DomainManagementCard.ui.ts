import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Separator } from '@humanlayer/ui/components/separator.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect, Schema } from 'effect'
import { CircleAlert, CircleCheckBig, ExternalLink, Globe, Plus, Trash2 } from 'lucide'
import { toast } from 'sonner'

const Domain = Schema.Struct({ domain: Schema.String, state: Schema.String })

export const DomainManagementCardProps = Schema.Struct({
	domains: Schema.Array(Domain),
	isAddingDomain: Schema.Boolean,
	isRemovingDomain: Schema.Boolean,
	isVerifyingDomain: Schema.Boolean,
})

export const DomainManagementCardEvents = UiSchema.TaggedEnum({
	AddedDomain: { domain: Schema.String },
	RemovedDomain: { domain: Schema.String, isVerified: Schema.Boolean },
	VerifiedDomain: {},
})

const DomainManagementCardMessage = UiSchema.TaggedEnum({
	UpdatedNewDomain: { value: Schema.String },
	ClickedShowAddForm: {},
	ClickedCancelAdd: {},
	RequestedAddDomain: {},
	ClickedRemoveDomain: { domain: Schema.String, isVerified: Schema.Boolean },
	ClickedVerifyDomain: {},
})

const ShowDomainError = Command.make(
	'cloud/settings/ShowDomainError',
	{ args: { message: Schema.String } },
	({ message }) => Effect.sync(() => toast.error(message)).pipe(Effect.as(Component.noop)),
)

const DOMAIN_REGEX = /^([a-z0-9]+(-[a-z0-9]+)*\.)+[a-z]{2,}$/i
const CONSUMER_DOMAINS = ['gmail.com', 'outlook.com', 'yahoo.com', 'hotmail.com']

const statusBadge = <Msg>(h: Html.H<Msg>, state: string) => {
	switch (state) {
		case 'verified':
			return Badge(h, { variant: 'default', class: 'gap-1' }).children(
				Icon(h, 'CircleCheckBig', CircleCheckBig, { class: 'h-3 w-3' }),
				'Verified',
			)
		case 'pending':
			return Badge(h, { variant: 'secondary', class: 'gap-1' }).children(
				Icon(h, 'CircleAlert', CircleAlert, { class: 'h-3 w-3' }),
				'Pending',
			)
		default:
			return undefined
	}
}

const DomainManagementCardDef = Html.component({
	name: 'DomainManagementCard',
	props: DomainManagementCardProps,
	model: Schema.Struct({ newDomain: Schema.String, showAddForm: Schema.Boolean }),
	message: DomainManagementCardMessage,
	events: DomainManagementCardEvents,
})

// `DomainManagementCard(h, { props: { domains, isAddingDomain, ... }, onEmit: { AddedDomain: ({ domain }) => msg, ... } })`.
export const DomainManagementCard = DomainManagementCardDef.make({
	init: () => ({ newDomain: '', showAddForm: false }),
	update: {
		UpdatedNewDomain: ($, { value }) => $.evolve({ newDomain: value }),
		ClickedShowAddForm: ($) => $.evolve({ showAddForm: true }),
		ClickedCancelAdd: ($) => $.evolve({ showAddForm: false, newDomain: '' }),
		RequestedAddDomain: ($) => {
			const newDomain = $.model.newDomain
			if (!newDomain) {
				return $.model
			}
			if (!DOMAIN_REGEX.test(newDomain)) {
				return $.run(ShowDomainError.make({ message: 'Please enter a valid domain (e.g., example.com)' }))
			}
			if (CONSUMER_DOMAINS.includes(newDomain.toLowerCase())) {
				return $.run(ShowDomainError.make({ message: 'Consumer email domains are not allowed' }))
			}
			return $.evolve({ newDomain: '', showAddForm: false }).emit(
				DomainManagementCardEvents.AddedDomain({ domain: newDomain }),
			)
		},
		ClickedRemoveDomain: ($, { domain, isVerified }) =>
			$.emit(DomainManagementCardEvents.RemovedDomain({ domain, isVerified })),
		ClickedVerifyDomain: ($) => $.emit(DomainManagementCardEvents.VerifiedDomain()),
	},
	view: (h, model) => {
		const { domains, isAddingDomain, isRemovingDomain, isVerifyingDomain } = h.props
		const canAddMoreDomains = domains.length < 5

		const addSection = () => {
			if (!canAddMoreDomains) {
				return []
			}
			return [
				Separator(h),
				model.showAddForm
					? h.div.class('space-y-4').children(
							h.div.class('space-y-2').children(
								Label(h).attr('for', 'new-domain').children('New Domain'),
								h.div.class('flex gap-2').children(
									Input(h, { type: 'text' })
										.attrs({ id: 'new-domain', placeholder: 'example.com' })
										.value(model.newDomain)
										.on('input', ({ value }) =>
											DomainManagementCardMessage.UpdatedNewDomain({ value }),
										)
										.on('keydown', ({ key }) =>
											key === 'Enter'
												? DomainManagementCardMessage.RequestedAddDomain()
												: undefined,
										)
										.disabled(isAddingDomain),
									Button(h)
										.on('click', DomainManagementCardMessage.RequestedAddDomain())
										.disabled(!model.newDomain || isAddingDomain)
										.children(isAddingDomain ? 'Adding...' : 'Add Domain'),
									Button(h, { variant: 'outline' })
										.on('click', DomainManagementCardMessage.ClickedCancelAdd())
										.disabled(isAddingDomain)
										.children('Cancel'),
								),
								h.p
									.class('text-xs text-muted-foreground')
									.children('Enter a domain name without http:// or https://'),
							),
						)
					: Button(h, { variant: 'outline', class: 'w-full' })
							.on('click', DomainManagementCardMessage.ClickedShowAddForm())
							.children(Icon(h, 'Plus', Plus, { class: 'mr-2 h-4 w-4' }), 'Add Domain'),
			]
		}

		return Card(h, { class: 'p-4' }).children(
			CardHeader(h).children(
				CardTitle(h).children('Organization Domains'),
				CardDescription(h).children(
					'Manage domains for your organization. Verified domains enable SSO and improve security.',
					domains.length > 0 ? ` (${domains.length}/5 domains)` : undefined,
				),
			),
			CardContent(h, { class: 'space-y-4' }).children(
				domains.length === 0
					? h.div
							.class('rounded-lg border border-dashed p-8 text-center')
							.children(
								Icon(h, 'Globe', Globe, { class: 'mx-auto h-12 w-12 text-muted-foreground/50' }),
								h.p
									.class('mt-2 text-sm text-muted-foreground')
									.children('No domains configured. Add your first domain to enable SSO.'),
							)
					: h.div.class('space-y-3').children(
							...domains.map((domain) =>
								h.div
									.key(domain.domain)
									.class('flex items-center justify-between rounded-lg border px-4 py-2')
									.children(
										h.div
											.class('flex items-center gap-3')
											.children(
												Icon(h, 'Globe', Globe, { class: 'h-4 w-4 text-muted-foreground' }),
												h.span.class('text-sm').children(domain.domain),
												statusBadge(h, domain.state),
											),
										h.div.class('flex items-center gap-2').children(
											domain.state === 'pending'
												? Button(h, { size: 'sm', variant: 'outline' })
														.on('click', DomainManagementCardMessage.ClickedVerifyDomain())
														.disabled(isVerifyingDomain)
														.children(
															isVerifyingDomain ? 'Loading...' : 'Verify',
															Icon(h, 'ExternalLink', ExternalLink, {
																class: 'ml-2 h-3 w-3',
															}),
														)
												: undefined,
											Button(h, {
												size: 'sm',
												variant: 'ghost',
												class: ' hover:text-destructive focus:ring-destructive hover:border-destructive hover:bg-destructive/20 text-destructive',
											})
												.on(
													'click',
													DomainManagementCardMessage.ClickedRemoveDomain({
														domain: domain.domain,
														isVerified: domain.state === 'verified',
													}),
												)
												.disabled(isRemovingDomain)
												.children(Icon(h, 'Trash2', Trash2, { class: 'h-4 w-4 \\' })),
										),
									),
							),
						),
				...addSection(),
				canAddMoreDomains
					? undefined
					: h.div
							.class('rounded-lg bg-muted/50 p-3')
							.children(
								h.p
									.class('text-sm text-muted-foreground')
									.children(
										'Maximum domain limit reached (5 domains). Remove an existing domain to add a new one.',
									),
							),
			),
		)
	},
})
