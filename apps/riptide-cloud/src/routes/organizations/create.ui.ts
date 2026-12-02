import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Textarea } from '@humanlayer/ui/components/textarea.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { normalizeOrganizationDomain } from '@humanlayer/ui/lib/organization-domain'
import * as Sentry from '@sentry/react'
import { Data, Effect, Schema, Stream } from 'effect'
import { ArrowLeft, Plus, X } from 'lucide'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { env } from '@/env'
import { switchOrganization } from '@/hooks/useSwitchOrganization.ui'
import { consumeAuthReturnTo } from '@/utils/auth-route-state'

import { isHumanlayerStaffEmail } from './create'

const OrganizationsCreateMessage = UiSchema.TaggedEnum({
	ChangedUserEmail: { email: Schema.NullOr(Schema.String) },
	UpdatedName: { value: Schema.String },
	UpdatedInviteEmails: { value: Schema.String },
	ToggledEulaAccepted: { checked: Schema.Boolean },
	ClickedAddDomain: {},
	UpdatedDomain: { index: Schema.Number, value: Schema.String },
	ClickedRemoveDomain: { index: Schema.Number },
	ClickedBack: {},
	SubmittedForm: {},
	SucceededCreateOrganization: {},
	FailedCreateOrganization: {},
})

const MAX_DOMAINS = 5

class RequestFailed extends Data.TaggedError('RequestFailed')<{ readonly cause: unknown }> {}

const attempt = <A>(run: () => Promise<A>) =>
	Effect.tryPromise({ try: run, catch: (cause) => new RequestFailed({ cause }) })

const messageOf = (error: unknown) =>
	typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
		? error.message
		: ''

// `createMutation.mutate(...)`: the request, then everything its `onSuccess` did (toast, org list refresh, switching to
// the new organization, leaving for the stored return route or /artifacts); a failure anywhere in it was the `onError`.
const CreateOrganization = Command.make(
	'cloud/organizations/CreateOrganization',
	{ args: { name: Schema.String, domains: Schema.Array(Schema.String), inviteEmails: Schema.String } },
	({ name, domains, inviteEmails: rawEmails }) =>
		Effect.gen(function* () {
			const { client, queryClient: apiQueryClient } = readApi()
			const parsedEmails = rawEmails
				.split(/[\s,]+/)
				.map((email) => email.trim())
				.filter((email) => email.includes('@'))
			const data = yield* attempt(() =>
				client.auth.user.organizations.create({
					name,
					domains: domains.map(normalizeOrganizationDomain).filter((domain) => domain.length > 0),
					eulaAccepted: true,
					inviteEmails: parsedEmails,
				}),
			)
			yield* Effect.sync(() => {
				if (data.failedInvites && data.failedInvites.length > 0) {
					toast.warning(
						`Organization created, but ${data.failedInvites.length} invite(s) failed. Manage invitations at /admin/invitations`,
						{ duration: 8000 },
					)
				} else {
					toast.success('Organization created!')
				}
			})
			yield* attempt(() =>
				readQueryClient().invalidateQueries({
					queryKey: apiQueryClient.auth.user.organizations.list.key({}),
				}),
			)
			yield* switchOrganization({ organizationId: data.workosOrganizationId })
			const returnTo = consumeAuthReturnTo()
			if (returnTo) {
				yield* navigate({
					to: returnTo.pathname,
					search: returnTo.search,
					hash: returnTo.hash,
					replace: true,
					// SAFETY: the stored return route was validated as an in-app path when it was captured; its type is only `string`.
				} as never)
			} else {
				yield* navigate({ to: '/artifacts' })
			}
		}).pipe(
			Effect.tapError(({ cause: error }) =>
				Effect.logError('Failed to create org:', error).pipe(
					Effect.andThen(
						Effect.sync(() => {
							Sentry.captureException(
								error instanceof Error ? error : new Error('Failed to create organization'),
								{ tags: { action: 'org_create' } },
							)
							toast.error(messageOf(error) || 'Failed to create organization')
						}),
					),
				),
			),
			Effect.match({
				onSuccess: () => OrganizationsCreateMessage.SucceededCreateOrganization(),
				onFailure: () => OrganizationsCreateMessage.FailedCreateOrganization(),
			}),
		),
)

const ShowNameRequired = Command.make('cloud/organizations/ShowNameRequired', { args: {} }, () =>
	Effect.sync(() => {
		toast.error('Organization name is required')
		return Component.noop
	}),
)

const GoToOrganizationSelect = Command.make('cloud/organizations/GoToOrganizationSelect', { args: {} }, () =>
	navigate({ to: '/organizations/select' }).pipe(Effect.as(Component.noop)),
)

const backButton = <Msg>(h: Html.H<Msg>, onClick: Msg) =>
	Button(h, { variant: 'ghost', size: 'sm', class: 'w-fit -ml-2 mb-2' })
		.on('click', onClick)
		.children(Icon(h, 'ArrowLeft', ArrowLeft, { class: 'h-4 w-4 mr-2' }), 'Back')

const blockedView = <Msg>(h: Html.H<Msg>, onBack: Msg) =>
	h.div.class('flex h-screen items-center justify-center p-4').children(
		Card(h, { class: 'w-full max-w-md p-4' }).children(
			CardHeader(h).children(
				backButton(h, onBack),
				CardTitle(h, { class: 'font-mono uppercase tracking-wider' }).children('New Organizations Closed'),
			),
			CardContent(h, { class: 'space-y-4 text-sm text-muted-foreground' }).children(
				h.p.children(
					'HumanLayer Cloud is shutting down as HumanLayer joins Factory, so it no longer accepts new organizations.',
					' ',
					h.a
						.attrs({
							href: 'https://humanlayer.com/blog/humanlayer-joins-factory',
							target: '_blank',
							rel: 'noopener noreferrer',
						})
						.class('underline text-foreground hover:text-primary')
						.children('Read the announcement'),
					'.',
				),
				h.p.children('If your team already has an org, ask a teammate for an invite.'),
				h.p.children(
					'To keep using HumanLayer, self-host the open source version from',
					' ',
					h.a
						.attrs({
							href: 'https://github.com/humanlayer/humanlayer',
							target: '_blank',
							rel: 'noopener noreferrer',
						})
						.class('underline text-foreground hover:text-primary')
						.children('github.com/humanlayer/humanlayer'),
					'.',
				),
			),
		),
	)

// The `/organizations/create` page: the create-organization form, or the closed notice when new organizations are blocked
// for everyone but HumanLayer staff.
export const OrganizationsCreateRoute = Html.component({
	name: 'OrganizationsCreateRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		userEmail: Schema.NullOr(Schema.String),
		name: Schema.String,
		domains: Schema.Array(Schema.String),
		inviteEmails: Schema.String,
		eulaAccepted: Schema.Boolean,
		// `createMutation.isPending`.
		pending: Schema.Boolean,
	}),
	message: OrganizationsCreateMessage,
	restore: false,
}).make({
	init: () => ({
		userEmail: readBridge(AuthBridge).user?.email ?? null,
		name: '',
		domains: [],
		inviteEmails: '',
		eulaAccepted: false,
		pending: false,
	}),
	update: {
		ChangedUserEmail: ($, { email }) => $.evolve({ userEmail: email }),
		UpdatedName: ($, { value }) => $.evolve({ name: value }),
		UpdatedInviteEmails: ($, { value }) => $.evolve({ inviteEmails: value }),
		ToggledEulaAccepted: ($, { checked }) => $.evolve({ eulaAccepted: checked }),
		ClickedAddDomain: ($) =>
			$.model.domains.length < MAX_DOMAINS ? $.evolve({ domains: (domains) => [...domains, ''] }) : $.model,
		UpdatedDomain: ($, { index, value }) =>
			$.evolve({ domains: (domains) => domains.map((domain, i) => (i === index ? value : domain)) }),
		ClickedRemoveDomain: ($, { index }) =>
			$.evolve({ domains: (domains) => domains.filter((_, i) => i !== index) }),
		ClickedBack: ($) => $.evolve({}).run(GoToOrganizationSelect.make({})),
		SubmittedForm: ($) => {
			if (!$.model.name.trim()) {
				return $.evolve({}).run(ShowNameRequired.make({}))
			}
			return $.evolve({ pending: true }).run(
				CreateOrganization.make({
					name: $.model.name.trim(),
					domains: $.model.domains,
					inviteEmails: $.model.inviteEmails,
				}),
			)
		},
		SucceededCreateOrganization: ($) => $.evolve({ pending: false }),
		FailedCreateOrganization: ($) => $.evolve({ pending: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'organizations-create-auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.email ?? null),
				Stream.changes,
				Stream.map((email) => OrganizationsCreateMessage.ChangedUserEmail({ email })),
			),
		),
	],
	view: (h, model) => {
		if (env.blockNewOrgCreation && !isHumanlayerStaffEmail(model.userEmail ?? undefined)) {
			return blockedView(h, OrganizationsCreateMessage.ClickedBack())
		}

		const { pending, domains } = model

		return h.div.class('flex h-screen items-center justify-center p-4').children(
			Card(h, { class: 'w-full max-w-md p-4' }).children(
				CardHeader(h).children(
					backButton(h, OrganizationsCreateMessage.ClickedBack()),
					CardTitle(h, { class: 'font-mono uppercase tracking-wider' }).children('Create Organization'),
				),
				CardContent(h).children(
					h.form
						.class('space-y-4')
						.on('submit', OrganizationsCreateMessage.SubmittedForm(), { preventDefault: true })
						.children(
							h.div.class('space-y-2').children(
								Label(h).attr('for', 'name').children('Organization Name'),
								Input(h)
									.attr('id', 'name')
									.attr('placeholder', 'My Company')
									.value(model.name)
									.on('input', ({ value }) => OrganizationsCreateMessage.UpdatedName({ value }))
									.disabled(pending),
							),
							h.div.class('space-y-2').children(
								Label(h).children('Domains (optional)'),
								domains.map((domain, index) =>
									h.div
										.key(String(index))
										.class('flex gap-2')
										.children(
											Input(h)
												.attr('placeholder', 'example.com')
												.value(domain)
												.on('input', ({ value }) =>
													OrganizationsCreateMessage.UpdatedDomain({ index, value }),
												)
												.disabled(pending),
											Button(h, { type: 'button', variant: 'ghost', size: 'icon' })
												.on('click', OrganizationsCreateMessage.ClickedRemoveDomain({ index }))
												.disabled(pending)
												.children(Icon(h, 'X', X, { class: 'h-4 w-4' })),
										),
								),
								domains.length < MAX_DOMAINS
									? Button(h, { type: 'button', variant: 'outline', size: 'sm' })
											.key('add-domain')
											.on('click', OrganizationsCreateMessage.ClickedAddDomain())
											.disabled(pending)
											.children(Icon(h, 'Plus', Plus, { class: 'h-4 w-4 mr-1' }), 'Add Domain')
									: null,
								h.p.class('text-xs text-muted-foreground').children(`${domains.length}/5 domains`),
							),
							h.div.class('space-y-2').children(
								Label(h).attr('for', 'inviteEmails').children('Invite Team Members (optional)'),
								Textarea(h)
									.attr('id', 'inviteEmails')
									.attr('placeholder', 'alice@example.com\nbob@example.com')
									.value(model.inviteEmails)
									.on('input', ({ value }) =>
										OrganizationsCreateMessage.UpdatedInviteEmails({ value }),
									)
									.disabled(pending)
									.attr('rows', '3'),
								h.p
									.class('text-xs text-muted-foreground')
									.children('Separate emails with commas, spaces, or new lines'),
								h.p
									.class('text-xs text-muted-foreground')
									.children(
										'Starter is free while your team has three or fewer active members. You can invite up to two teammates now; larger teams can upgrade after setup.',
									),
							),
							h.div.class('flex items-center space-x-2 py-2').children(
								Checkbox(h, {
									key: 'eula-accepted',
									id: 'eula-accepted',
									checked: model.eulaAccepted,
									onCheckedChange: (checked) =>
										OrganizationsCreateMessage.ToggledEulaAccepted({ checked }),
									disabled: pending,
								}),
								Label(h, { class: 'text-sm text-muted-foreground cursor-pointer' })
									.attr('for', 'eula-accepted')
									.children(
										'I agree to the',
										' ',
										h.a
											.attrs({
												href: 'https://humanlayer.dev/legal/eula',
												target: '_blank',
												rel: 'noopener noreferrer',
											})
											.class('underline text-foreground hover:text-primary')
											.children('End User License Agreement'),
									),
							),
							Button(h, { type: 'submit', class: 'w-full' })
								.disabled(pending || !model.eulaAccepted)
								.children(
									pending
										? [
												SyncGridAnimation(h, {
													variant: 'snake',
													size: 'sm',
													speed: 120,
													class: 'mr-2',
												}),
												'Creating...',
											]
										: 'Create Organization',
								),
						),
				),
			),
		)
	},
})
