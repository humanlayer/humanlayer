import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Card, CardHeader } from '@humanlayer/ui/components/card.ui'
import { Separator } from '@humanlayer/ui/components/separator.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema, Stream } from 'effect'
import { Building2 } from 'lucide'

import { OrganizationCreateForm } from '@/components/organizations/OrganizationCreateForm.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'

// HumanLayer staff (humanlayer.dev / humanlayer.com) may still create orgs even
// when new org creation is blocked for the environment.
const isHumanlayerStaffEmail = (email: string | undefined): boolean => {
	const domain = email?.split('@')[1]?.toLowerCase()
	return domain === 'humanlayer.dev' || domain === 'humanlayer.com'
}

const linkClass = 'underline text-foreground hover:text-primary'

const OrganizationCreationBlocked = <Msg>(h: Html.H<Msg>) =>
	h.div.class('flex flex-col h-full grow items-center justify-center bg-background').children(
		Card(h, { class: 'w-md p-6' }).children(
			CardHeader(h, { class: 'flex flex-col gap-2 w-full items-center text-center' }).children(
				Icon(h, 'Building2', Building2, { class: 'mx-auto mb-4 size-12 text-muted-foreground' }),
				h.p.class('text-xl font-semibold').children('New Organizations Closed'),
			),
			Separator(h, { class: 'my-4' }),
			h.div.class('flex flex-col gap-4 text-sm text-muted-foreground').children(
				h.p.children(
					'HumanLayer Cloud is shutting down as HumanLayer joins Factory, so it no longer accepts new organizations. ',
					h.a
						.attrs({
							href: 'https://humanlayer.com/blog/humanlayer-joins-factory',
							target: '_blank',
							rel: 'noopener noreferrer',
						})
						.class(linkClass)
						.children('Read the announcement'),
					'.',
				),
				h.p.children('If your team already has an org, ask a teammate for an invite.'),
				h.p.children(
					'To keep using HumanLayer, self-host the open source version from ',
					h.a
						.attrs({
							href: 'https://github.com/humanlayer/humanlayer',
							target: '_blank',
							rel: 'noopener noreferrer',
						})
						.class(linkClass)
						.children('github.com/humanlayer/humanlayer'),
					'.',
				),
			),
		),
	)

export const OrganizationCreatePageMessage = UiSchema.TaggedEnum({
	ChangedUserEmail: { email: Schema.UndefinedOr(Schema.String) },
})

/** The `/auth/organizations/create` route: the create form, or a notice while new organizations are closed. */
export const OrganizationCreatePage = Html.component({
	name: 'OrganizationCreatePage',
	props: Schema.Struct({}),
	model: Schema.Struct({ email: Schema.UndefinedOr(Schema.String) }),
	message: OrganizationCreatePageMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ email: undefined }),
	update: {
		ChangedUserEmail: ($, { email }) => $.evolve({ email }),
	},
	subscriptions: () => [
		Subscription.make(
			'user-email',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.email),
				Stream.changes,
				Stream.map((email) => OrganizationCreatePageMessage.ChangedUserEmail({ email })),
			),
		),
	],
	view: (h, { email }) => {
		const blocked = import.meta.env.VITE_PUBLIC_BLOCK_NEW_ORG_CREATION === 'true'
		if (blocked && !isHumanlayerStaffEmail(email)) {
			return OrganizationCreationBlocked(h)
		}
		return h.div
			.class('flex flex-col h-full grow items-center justify-center bg-background')
			.children(
				Card(h, { class: 'w-md p-6' }).children(
					CardHeader(h, { class: 'flex flex-col gap-2 w-full items-center text-center' }).children(
						Icon(h, 'Building2', Building2, { class: 'mx-auto mb-4 size-12 text-muted-foreground' }),
						h.p.class('text-xl font-semibold').children('Create Organization'),
						h.p.class('text-muted-foreground').children('Set up a new organization to get started.'),
					),
					Separator(h, { class: 'my-4' }),
					OrganizationCreateForm(h, { props: {} }),
				),
			)
	},
})
