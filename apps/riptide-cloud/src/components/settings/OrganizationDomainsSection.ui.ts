import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { CircleAlert, CircleCheckBig, ExternalLink, Globe, Plus, Trash2 } from 'lucide'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

import { RemoveDomainDialog } from './RemoveDomainDialog.ui'

type Organization = RiptideApiOutputs['auth']['organizations']['getCurrent']

const DOMAIN_REGEX = /^([a-z0-9]+(-[a-z0-9]+)*\.)+[a-z]{2,}$/i
const CONSUMER_DOMAINS = ['gmail.com', 'outlook.com', 'yahoo.com', 'hotmail.com']

const DomainToRemove = Schema.Struct({ domain: Schema.String, isVerified: Schema.Boolean })

const OrganizationDomainsSectionMessage = UiSchema.TaggedEnum({
	ChangedOrganization: { organization: opaque<QueryObserverResult<Organization>>() },
	UpdatedNewDomain: { value: Schema.String },
	ClickedShowAddForm: {},
	ClickedCancelAdd: {},
	RequestedAddDomain: {},
	ClickedVerifyDomain: {},
	ClickedRemoveDomain: { domain: Schema.String, isVerified: Schema.Boolean },
	RequestedCloseRemoveDialog: {},
	ConfirmedRemoveDomain: {},
	SettledPortalLink: {},
	SucceededAddDomain: {},
	FailedAddDomain: {},
	SettledRemoveDomain: {},
})

type Message = typeof OrganizationDomainsSectionMessage.Type

const ShowError = Command.make(
	'cloud/settings/ShowOrganizationDomainError',
	{ args: { message: Schema.String } },
	({ message }) => Effect.sync(() => toast.error(message)).pipe(Effect.as(Component.noop)),
)

// `generatePortalLinkMutation`: onSuccess navigated to the link; onError logged, reported and toasted.
const GeneratePortalLink = Command.make('cloud/settings/GenerateDomainPortalLink', {}, () =>
	Effect.suspend(() =>
		mutate(readApi().queryClient.auth.admin.organizations.generatePortalLink.mutationOptions(), {
			intent: 'domain_verification',
		}),
	).pipe(
		Effect.tap((data) =>
			Effect.sync(() => {
				window.location.href = data.link
			}),
		),
		Effect.tapError((error) =>
			Effect.logError('Failed to generate portal link:', error).pipe(
				Effect.andThen(
					Effect.sync(() => {
						Sentry.captureException(
							error instanceof Error ? error : new Error('Failed to generate portal link'),
							{ tags: { action: 'generate_portal_link' } },
						)
						toast.error('Unable to generate verification link. Please try again.')
					}),
				),
			),
		),
		Effect.match({
			onSuccess: (): Message => OrganizationDomainsSectionMessage.SettledPortalLink(),
			onFailure: (): Message => OrganizationDomainsSectionMessage.SettledPortalLink(),
		}),
	),
)

// `addDomainMutation`: onSuccess toasted and cleared the form; onError picked a toast by the error code.
const AddDomain = Command.make('cloud/settings/AddOrganizationDomain', { args: { domain: Schema.String } }, (input) =>
	Effect.suspend(() =>
		mutate(readApi().queryClient.auth.admin.organizations.addDomain.mutationOptions(), input),
	).pipe(
		Effect.tap(() => Effect.sync(() => toast.success('Domain added successfully'))),
		Effect.tapError((error) =>
			Effect.logError('Failed to add domain:', error).pipe(
				Effect.andThen(
					Effect.sync(() => {
						if (!isDefinedError(error)) {
							Sentry.captureException(
								error instanceof Error ? error : new Error('Failed to add domain'),
								{ tags: { action: 'add_domain' } },
							)
							toast.error(error.message || 'Unable to add domain. Please try again.')
							return
						}
						Sentry.captureException(error, { tags: { action: 'add_domain', error_code: error.code } })
						if (error.code === 'DOMAIN_LIMIT_EXCEEDED') {
							toast.error('Maximum domain limit reached (5 domains)')
						} else if (error.code === 'DOMAIN_ALREADY_EXISTS') {
							toast.error('This domain already exists in your organization')
						} else if (error.code === 'INVALID_DOMAIN') {
							toast.error(error.data?.message || 'Invalid domain')
						} else {
							toast.error(error.message || 'Unable to add domain. Please try again.')
						}
					}),
				),
			),
		),
		Effect.match({
			onSuccess: (): Message => OrganizationDomainsSectionMessage.SucceededAddDomain(),
			onFailure: (): Message => OrganizationDomainsSectionMessage.FailedAddDomain(),
		}),
	),
)

// `removeDomainMutation`: both outcomes closed the dialog and cleared the target.
const RemoveDomain = Command.make(
	'cloud/settings/RemoveOrganizationDomain',
	{ args: { domain: Schema.String } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.auth.admin.organizations.removeDomain.mutationOptions(), input),
		).pipe(
			Effect.tap(() => Effect.sync(() => toast.success('Domain removed successfully'))),
			Effect.tapError((error) =>
				Effect.logError('Failed to remove domain:', error).pipe(
					Effect.andThen(
						Effect.sync(() => {
							if (isDefinedError(error) && error.code === 'DOMAIN_NOT_FOUND') {
								Sentry.captureException(error, {
									tags: { action: 'remove_domain', error_code: error.code },
								})
								toast.error('Domain not found. It may have already been removed.')
							} else {
								Sentry.captureException(
									error instanceof Error ? error : new Error('Failed to remove domain'),
									{ tags: { action: 'remove_domain' } },
								)
								toast.error(error.message || 'Unable to remove domain. Please try again.')
							}
						}),
					),
				),
			),
			Effect.match({
				onSuccess: (): Message => OrganizationDomainsSectionMessage.SettledRemoveDomain(),
				onFailure: (): Message => OrganizationDomainsSectionMessage.SettledRemoveDomain(),
			}),
		),
)

// `void organizationQuery.refetch()`.
const RefetchOrganization = Command.make('cloud/settings/RefetchOrganizationDomains', {}, () =>
	Effect.tryPromise(() =>
		readQueryClient().refetchQueries({
			queryKey: readApi().queryClient.auth.organizations.getCurrent.queryKey({ input: {} }),
		}),
	).pipe(Effect.ignore, Effect.as(Component.noop)),
)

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

// `OrganizationDomainsSection(h, { props: {} })`.
export const OrganizationDomainsSection = Html.component({
	name: 'OrganizationDomainsSection',
	model: Schema.Struct({
		newDomain: Schema.String,
		isAddingDomain: Schema.Boolean,
		alertDialogOpen: Schema.Boolean,
		domainToRemove: Schema.NullOr(DomainToRemove),
		// `useQuery(getCurrent)`: null until the observer has reported.
		organization: Schema.NullOr(opaque<QueryObserverResult<Organization>>()),
		// `isPending` of the portal link, add and remove mutations.
		isGeneratingPortalLink: Schema.Boolean,
		isAddPending: Schema.Boolean,
		isRemovePending: Schema.Boolean,
	}),
	message: OrganizationDomainsSectionMessage,
}).make({
	init: () => ({
		newDomain: '',
		isAddingDomain: false,
		alertDialogOpen: false,
		domainToRemove: null,
		organization: null,
		isGeneratingPortalLink: false,
		isAddPending: false,
		isRemovePending: false,
	}),
	update: {
		ChangedOrganization: ($, { organization }) => $.evolve({ organization }),
		UpdatedNewDomain: ($, { value }) => $.evolve({ newDomain: value }),
		ClickedShowAddForm: ($) => $.evolve({ isAddingDomain: true }),
		ClickedCancelAdd: ($) => $.evolve({ isAddingDomain: false, newDomain: '' }),
		RequestedAddDomain: ($) => {
			const newDomain = $.model.newDomain
			if (!newDomain) {
				return $.model
			}
			if (!DOMAIN_REGEX.test(newDomain)) {
				return $.run(ShowError.make({ message: 'Please enter a valid domain (e.g., example.com)' }))
			}
			if (CONSUMER_DOMAINS.includes(newDomain.toLowerCase())) {
				return $.run(ShowError.make({ message: 'Consumer email domains are not allowed' }))
			}
			return $.evolve({ isAddPending: true }).run(AddDomain.make({ domain: newDomain }))
		},
		ClickedVerifyDomain: ($) => $.evolve({ isGeneratingPortalLink: true }).run(GeneratePortalLink.make({})),
		ClickedRemoveDomain: ($, { domain, isVerified }) =>
			$.evolve({ domainToRemove: { domain, isVerified }, alertDialogOpen: true }),
		RequestedCloseRemoveDialog: ($) => $.evolve({ alertDialogOpen: false }),
		ConfirmedRemoveDomain: ($) =>
			$.model.domainToRemove === null
				? $.model
				: $.evolve({ isRemovePending: true }).run(RemoveDomain.make({ domain: $.model.domainToRemove.domain })),
		SettledPortalLink: ($) => $.evolve({ isGeneratingPortalLink: false }),
		SucceededAddDomain: ($) =>
			$.evolve({ isAddPending: false, newDomain: '', isAddingDomain: false }).run(RefetchOrganization.make({})),
		FailedAddDomain: ($) => $.evolve({ isAddPending: false }),
		SettledRemoveDomain: ($) =>
			$.evolve({ isRemovePending: false, alertDialogOpen: false, domainToRemove: null }).run(
				RefetchOrganization.make({}),
			),
	},
	subscriptions: () => [
		Subscription.make(
			'organization',
			apiQueryStream((api) =>
				api.queryClient.auth.organizations.getCurrent.queryOptions({ input: {}, refetchInterval: 30_000 }),
			).pipe(
				Stream.map((organization) => OrganizationDomainsSectionMessage.ChangedOrganization({ organization })),
			),
		),
	],
	view: (h, model) => {
		const domains = model.organization?.data?.domains || []
		const canAddMoreDomains = domains.length < 5

		const domainRow = (domain: (typeof domains)[number]) =>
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
									.on('click', OrganizationDomainsSectionMessage.ClickedVerifyDomain())
									.disabled(model.isGeneratingPortalLink)
									.children(
										model.isGeneratingPortalLink ? 'Loading...' : 'Verify',
										Icon(h, 'ExternalLink', ExternalLink, { class: 'ml-2 h-3 w-3' }),
									)
							: undefined,
						Button(h, {
							size: 'sm',
							variant: 'ghost',
							class: ' hover:text-destructive focus:ring-destructive hover:border-destructive hover:bg-destructive/20 text-destructive',
						})
							.on(
								'click',
								OrganizationDomainsSectionMessage.ClickedRemoveDomain({
									domain: domain.domain,
									isVerified: domain.state === 'verified',
								}),
							)
							.disabled(model.isRemovePending)
							.children(Icon(h, 'Trash2', Trash2, { class: 'h-4 w-4' })),
					),
				)

		const addForm = () =>
			h.div.class('space-y-4').children(
				h.div.class('space-y-2').children(
					Label(h).attr('for', 'new-domain').children('New Domain'),
					h.div.class('flex gap-2').children(
						Input(h, { type: 'text' })
							.attrs({ id: 'new-domain', placeholder: 'example.com' })
							.value(model.newDomain)
							.on('input', ({ value }) => OrganizationDomainsSectionMessage.UpdatedNewDomain({ value }))
							.on('keydown', ({ key }) =>
								key === 'Enter' ? OrganizationDomainsSectionMessage.RequestedAddDomain() : undefined,
							)
							.disabled(model.isAddPending),
						Button(h)
							.on('click', OrganizationDomainsSectionMessage.RequestedAddDomain())
							.disabled(!model.newDomain || model.isAddPending)
							.children(model.isAddPending ? 'Adding...' : 'Add Domain'),
						Button(h, { variant: 'outline' })
							.on('click', OrganizationDomainsSectionMessage.ClickedCancelAdd())
							.disabled(model.isAddPending)
							.children('Cancel'),
					),
					h.p
						.class('text-xs text-muted-foreground')
						.children('Enter a domain name without http:// or https://'),
				),
			)

		const addControl = () => {
			if (!canAddMoreDomains) {
				return undefined
			}
			return model.isAddingDomain
				? addForm()
				: Button(h, { variant: 'outline' })
						.on('click', OrganizationDomainsSectionMessage.ClickedShowAddForm())
						.children(Icon(h, 'Plus', Plus, { class: 'mr-2 h-4 w-4' }), 'Add Domain')
		}

		return h.section.children(
			h.div
				.class('mb-4')
				.children(
					h.h2.class('text-base font-semibold').children('Organization Domains'),
					h.p
						.class('text-sm text-muted-foreground')
						.children(
							'Manage domains for your organization. Verified domains enable SSO and improve security.',
							domains.length > 0 ? ` (${domains.length}/5 domains)` : undefined,
						),
				),
			h.div
				.class('max-w-2xl space-y-4')
				.children(
					domains.length === 0
						? h.div
								.class('rounded-lg border border-dashed p-8 text-center')
								.children(
									Icon(h, 'Globe', Globe, { class: 'mx-auto h-12 w-12 text-muted-foreground/50' }),
									h.p
										.class('mt-2 text-sm text-muted-foreground')
										.children('No domains configured. Add your first domain to enable SSO.'),
								)
						: h.div.class('space-y-3').children(...domains.map(domainRow)),
					addControl(),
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
			// A top-layer dialog: the React fragment's sibling, drawn in place as the section's last child (it adds no node while closed).
			RemoveDomainDialog(h, {
				open: model.alertDialogOpen,
				domainToRemove: model.domainToRemove,
				isPending: model.isRemovePending,
				onClose: () => OrganizationDomainsSectionMessage.RequestedCloseRemoveDialog(),
				onConfirm: () => OrganizationDomainsSectionMessage.ConfirmedRemoveDomain(),
			}),
		)
	},
})
