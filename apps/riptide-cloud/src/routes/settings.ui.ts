import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Separator } from '@humanlayer/ui/components/separator.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { Check, Copy } from 'lucide'
import { toast } from 'sonner'

import { BillingTabContent } from '@/components/settings/BillingTabContent.ui'
import { ExperimentsSection } from '@/components/settings/ExperimentsSection.ui'
import { IntegrationsSection } from '@/components/settings/IntegrationsSection.ui'
import { OptionalFeaturesSection } from '@/components/settings/OptionalFeaturesSection.ui'
import { OrganizationDomainsSection } from '@/components/settings/OrganizationDomainsSection.ui'
import { TaskSharingSection } from '@/components/settings/TaskSharingSection.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate, searchParamStream } from '@/effect-ui/router.ui'
import { env } from '@/env'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { userInfoStream } from '@/hooks/useUserInfo.ui'
import { BillingRedirectResult } from '@/lib/billing/components/BillingRedirectResult.ui'

const COPIED_RESET_DELAY = '2 seconds'

// 'loading' covers `isLoading || !user || !organizationId || !role || !roles`: the page draws nothing then.
const AccessState = Schema.Literals(['loading', 'admin', 'member'])

const SettingsRouteMessage = UiSchema.TaggedEnum({
	ChangedAccess: { access: AccessState },
	ChangedBillingVisible: { visible: Schema.Boolean },
	ChangedBilling: { billing: Schema.UndefinedOr(Schema.String) },
	ChangedBillingError: { billingError: Schema.UndefinedOr(Schema.String) },
	ChangedDbOrganizationId: { dbOrganizationId: Schema.UndefinedOr(Schema.String) },
	ClickedCopy: {},
	CopiedOrganizationId: {},
	ResetCopied: {},
	HandledBillingRedirect: {},
})

const CopyOrganizationId = Command.make(
	'cloud/settings/CopyOrganizationId',
	{ args: { text: Schema.String } },
	({ text }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
			Effect.tap(() =>
				Effect.sync(() => {
					toast.success('Organization ID copied to clipboard')
				}),
			),
			Effect.as(SettingsRouteMessage.CopiedOrganizationId()),
			// The React handler let a rejected write go unhandled: nothing changes on screen.
			Effect.catch(() => Effect.succeed(Component.noop)),
		),
)

const WaitToResetCopied = Command.make('cloud/settings/WaitToResetCopied', { args: {} }, () =>
	Effect.sleep(COPIED_RESET_DELAY).pipe(Effect.as(SettingsRouteMessage.ResetCopied())),
)

// The billing redirect was handled: refresh the billing info and drop `billing` / `billing_error` from the URL.
const FinishBillingRedirect = Command.make('cloud/settings/FinishBillingRedirect', { args: {} }, () =>
	Effect.suspend(() => {
		void readQueryClient().invalidateQueries({
			queryKey: readApi().queryClient.auth.admin.billing.info.key(),
		})
		return navigate({
			to: '/settings',
			search: (previous) => ({ ...previous, billing: undefined, billing_error: undefined }),
			replace: true,
		})
	}).pipe(Effect.as(Component.noop)),
)

const accessOf = (auth: {
	readonly isLoading: boolean
	readonly user: unknown
	readonly organizationId: string | null | undefined
	readonly role: string | null | undefined
	readonly roles: readonly string[] | null | undefined
}): typeof AccessState.Type => {
	if (auth.isLoading || !auth.user || !auth.organizationId || !auth.role || !auth.roles) {
		return 'loading'
	}
	return auth.roles.includes('admin') ? 'admin' : 'member'
}

const asOptionalString = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined)

// `routes/settings.tsx`'s `OrganizationIdBlock`.
const OrganizationIdBlock = <Msg>(
	h: Html.H<Msg>,
	input: { readonly dbOrganizationId: string | undefined; readonly copied: boolean; readonly onCopy: Msg },
) =>
	h.div.class('max-w-5xl mb-8').children(
		h.p.class('text-xs text-muted-foreground uppercase tracking-wide font-medium mb-2').children('Organization ID'),
		h.div.class('relative').children(
			h.pre
				.class('overflow-x-auto rounded-lg bg-muted p-4 pr-14 font-mono text-sm')
				.children(h.code.children(input.dbOrganizationId ?? '—')),
			Button(h, { variant: 'outline', size: 'icon', class: 'absolute right-2 top-2 h-8 w-8' })
				.on('click', input.onCopy)
				.disabled(!input.dbOrganizationId)
				.attr('aria-label', 'Copy organization ID')
				.children(
					input.copied
						? Icon(h, 'Check', Check, { class: 'h-4 w-4' })
						: Icon(h, 'Copy', Copy, { class: 'h-4 w-4' }),
				),
		),
	)

// The organization settings page (`routes/settings.tsx`'s `SettingsPage`): admins only.
export const SettingsRoute = Html.component({
	name: 'SettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({
		access: AccessState,
		billingVisible: Schema.Boolean,
		billing: Schema.UndefinedOr(Schema.String),
		billingError: Schema.UndefinedOr(Schema.String),
		dbOrganizationId: Schema.UndefinedOr(Schema.String),
		copied: Schema.Boolean,
	}),
	message: SettingsRouteMessage,
}).make({
	init: () => ({
		access: 'loading' as const,
		billingVisible: env.billingEnforcementEnabled || useSettingsStore.getState().billingPreviewEnabled,
		billing: undefined,
		billingError: undefined,
		dbOrganizationId: undefined,
		copied: false,
	}),
	update: {
		ChangedAccess: ($, { access }) => $.evolve({ access }),
		ChangedBillingVisible: ($, { visible }) => $.evolve({ billingVisible: visible }),
		ChangedBilling: ($, { billing }) => $.evolve({ billing }),
		ChangedBillingError: ($, { billingError }) => $.evolve({ billingError }),
		ChangedDbOrganizationId: ($, { dbOrganizationId }) => $.evolve({ dbOrganizationId }),
		ClickedCopy: ($) =>
			$.model.dbOrganizationId ? $.run(CopyOrganizationId.make({ text: $.model.dbOrganizationId })) : $.model,
		CopiedOrganizationId: ($) => $.evolve({ copied: true }).run(WaitToResetCopied.make({})),
		ResetCopied: ($) => $.evolve({ copied: false }),
		HandledBillingRedirect: ($) => $.run(FinishBillingRedirect.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'access',
			bridgeStream(AuthBridge).pipe(
				Stream.map(accessOf),
				Stream.changes,
				Stream.map((access) => SettingsRouteMessage.ChangedAccess({ access })),
			),
		),
		Subscription.make(
			'billing-visible',
			zustandStream(useSettingsStore, (state) => state.billingPreviewEnabled).pipe(
				Stream.map((preview) =>
					SettingsRouteMessage.ChangedBillingVisible({ visible: env.billingEnforcementEnabled || preview }),
				),
			),
		),
		Subscription.make(
			'billing',
			searchParamStream('billing').pipe(
				Stream.map((value) => SettingsRouteMessage.ChangedBilling({ billing: asOptionalString(value) })),
			),
		),
		Subscription.make(
			'billing-error',
			searchParamStream('billing_error').pipe(
				Stream.map((value) =>
					SettingsRouteMessage.ChangedBillingError({ billingError: asOptionalString(value) }),
				),
			),
		),
		Subscription.make(
			'organization-id',
			userInfoStream().pipe(
				Stream.map((info) => info.dbOrganizationId),
				Stream.changes,
				Stream.map((dbOrganizationId) => SettingsRouteMessage.ChangedDbOrganizationId({ dbOrganizationId })),
			),
		),
	],
	view: (h, model) => {
		if (model.access === 'loading') {
			return h.text('')
		}
		if (model.access === 'member') {
			return h.div
				.class('flex h-full items-center justify-center p-6')
				.children(
					h.p
						.class('text-sm text-muted-foreground')
						.children('Organization settings are available to admins only.'),
				)
		}

		const { billing, billingError } = model
		return h.div.class('w-full p-6').children(
			billing || billingError
				? BillingRedirectResult(h, {
						key: `${billing ?? ''}:${billingError ?? ''}`,
						props: { billing, billingError },
						onEmit: { Handled: () => SettingsRouteMessage.HandledBillingRedirect() },
					})
				: null,
			// Page Header
			h.div
				.class('mb-8')
				.children(
					h.h1.class('text-lg font-bold').children('Settings'),
					h.p
						.class('text-md text-muted-foreground')
						.children('Manage your organization settings and configuration'),
				),
			OrganizationIdBlock(h, {
				dbOrganizationId: model.dbOrganizationId,
				copied: model.copied,
				onCopy: SettingsRouteMessage.ClickedCopy(),
			}),
			h.div
				.class('max-w-5xl space-y-8')
				.children(
					OptionalFeaturesSection(h, { props: {} }),
					Separator(h),
					TaskSharingSection(h, { props: {} }),
					Separator(h),
					IntegrationsSection(h, { props: {} }),
					model.billingVisible
						? [
								Separator(h),
								h.section.children(
									h.div
										.class('mb-4')
										.children(
											h.h2.class('text-base font-semibold').children('Billing'),
											h.p
												.class('text-sm text-muted-foreground')
												.children("Manage your organization's billing and subscription."),
										),
									BillingTabContent(h, { props: {} }),
								),
							]
						: null,
					Separator(h),
					ExperimentsSection(h, { props: {} }),
					Separator(h),
					OrganizationDomainsSection(h, { props: {} }),
				),
		)
	},
})
