import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { BillingSection } from '@humanlayer/ui/components/billing/billing-section.ui'
import { ManageSubscriptionSection } from '@humanlayer/ui/components/billing/manage-subscription-section.ui'
import { PromoCodeSection } from '@humanlayer/ui/components/billing/promo-code-section.ui'
import type {
	BillingDiscount,
	BillingNextInvoice,
	BillingPaymentMethod,
	BillingRolloutDisplayState,
	BillingTier,
	SubscriptionStatus,
} from '@humanlayer/ui/components/billing/types'
import { Button } from '@humanlayer/ui/components/button.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { getBillingCheckoutClient } from '@/domains/billing/checkout-client'
import { getDowngradeCapacityMessage, getStarterDowngradeEligibility } from '@/domains/billing/downgrade'
import { DowngradeToStarterAction } from '@/domains/billing/DowngradeToStarterAction.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import {
	applyPromotionCode,
	billingAdminStream,
	billingInfoStream,
	createCheckoutSession,
	createPortalSession,
	downgradeToStarter,
	resyncSeats,
	startUpgrade,
} from '@/hooks/useBillingInfo.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { buildConfig } from '@/lib/config'
import { openExternal } from '@/lib/url-opener'

type BillingResult = Stream.Success<ReturnType<typeof billingInfoStream>>

const ACTIONS = ['checkout', 'upgrade', 'portal', 'resync', 'downgrade', 'promo'] as const
const BillingAction = Schema.Literals(ACTIONS)
type BillingAction = typeof BillingAction.Type
const UrlAction = Schema.Literals(['checkout', 'upgrade', 'portal'])

const URL_FAILURES = new Map<typeof UrlAction.Type, string>([
	['checkout', 'Unable to start checkout. Please try again.'],
	['upgrade', 'Unable to start upgrade. Please try again.'],
	['portal', 'Unable to open billing portal. Please try again.'],
])

const Pending = Schema.Struct({
	checkout: Schema.Boolean,
	upgrade: Schema.Boolean,
	portal: Schema.Boolean,
	resync: Schema.Boolean,
	downgrade: Schema.Boolean,
	promo: Schema.Boolean,
})

const NONE_PENDING = {
	checkout: false,
	upgrade: false,
	portal: false,
	resync: false,
	downgrade: false,
	promo: false,
}

export const BillingTabContentMessage = UiSchema.TaggedEnum({
	ChangedVisible: { visible: Schema.Boolean },
	ChangedAdmin: { isOrgAdmin: Schema.Boolean, isUserInfoLoading: Schema.Boolean },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ChangedBilling: { billing: opaque<BillingResult>() },
	ChangedPromoCode: { code: Schema.String },
	ClickedStartCheckout: {},
	ClickedStartUpgrade: {},
	ClickedOpenPortal: {},
	ClickedResyncSeats: {},
	ClickedDowngrade: {},
	ClickedApplyPromoCode: {},
	ReceivedUrl: { action: UrlAction, url: Schema.String },
	SettledAction: { action: BillingAction },
	AppliedPromoCode: {},
})

const startUrlCommand = <E>(
	id: string,
	action: typeof UrlAction.Type,
	run: (input: {
		readonly checkoutAttemptId: string
		readonly client: ReturnType<typeof getBillingCheckoutClient>
	}) => Effect.Effect<{ readonly url: string }, E>,
) =>
	Command.make(id, {}, () =>
		Effect.suspend(() => run({ checkoutAttemptId: crypto.randomUUID(), client: getBillingCheckoutClient() })).pipe(
			Effect.matchEffect({
				onSuccess: ({ url }) => Effect.succeed(BillingTabContentMessage.ReceivedUrl({ action, url })),
				onFailure: () =>
					Effect.sync(() => toast.error(URL_FAILURES.get(action))).pipe(
						Effect.as(BillingTabContentMessage.SettledAction({ action })),
					),
			}),
		),
	)

const StartCheckout = startUrlCommand('app/settings/billing/StartCheckout', 'checkout', createCheckoutSession)
const StartUpgrade = startUrlCommand('app/settings/billing/StartUpgrade', 'upgrade', startUpgrade)
const OpenPortal = Command.make('app/settings/billing/OpenPortal', {}, () =>
	Effect.suspend(() => createPortalSession({ returnUrl: `${window.location.origin}/sessions` })).pipe(
		Effect.matchEffect({
			onSuccess: ({ url }) => Effect.succeed(BillingTabContentMessage.ReceivedUrl({ action: 'portal', url })),
			onFailure: () =>
				Effect.sync(() => toast.error(URL_FAILURES.get('portal'))).pipe(
					Effect.as(BillingTabContentMessage.SettledAction({ action: 'portal' })),
				),
		}),
	),
)

const OpenExternalUrl = Command.make(
	'app/settings/billing/OpenExternalUrl',
	{ args: { action: UrlAction, url: Schema.String } },
	({ action, url }) =>
		Effect.tryPromise(() => openExternal(url)).pipe(
			Effect.catch(() => Effect.sync(() => toast.error(URL_FAILURES.get(action)))),
			Effect.as(Component.noop),
		),
)

const ResyncSeats = Command.make('app/settings/billing/ResyncSeats', {}, () =>
	Effect.suspend(() => resyncSeats({})).pipe(
		Effect.matchEffect({
			onSuccess: (result) =>
				Effect.sync(() => {
					const changeText = result.stripeQuantityChanged
						? 'Stripe quantity was updated.'
						: 'Stripe quantity was already current.'
					toast.success(
						`Seat count re-synced: ${result.seatCount} active seat${result.seatCount === 1 ? '' : 's'}. ${changeText}`,
					)
				}),
			onFailure: () => Effect.sync(() => toast.error('Unable to re-sync seat count. Please try again.')),
		}),
		Effect.as(BillingTabContentMessage.SettledAction({ action: 'resync' })),
	),
)

const DowngradeToStarter = Command.make('app/settings/billing/DowngradeToStarter', {}, () =>
	Effect.suspend(() => downgradeToStarter({})).pipe(
		Effect.matchEffect({
			onSuccess: (result) =>
				Effect.sync(() =>
					toast.success(
						`Downgraded to Starter for ${result.activeMemberCount} active member${result.activeMemberCount === 1 ? '' : 's'}.`,
					),
				),
			onFailure: (error) =>
				Effect.sync(() => {
					const capacityMessage = getDowngradeCapacityMessage(error)
					toast.error(capacityMessage ?? 'Unable to downgrade to Starter. Refresh billing and try again.')
				}),
		}),
		Effect.as(BillingTabContentMessage.SettledAction({ action: 'downgrade' })),
	),
)

const ApplyPromoCode = Command.make(
	'app/settings/billing/ApplyPromoCode',
	{ args: { code: Schema.String } },
	({ code }) =>
		Effect.suspend(() => applyPromotionCode({ code })).pipe(
			Effect.matchEffect({
				onSuccess: () =>
					Effect.sync(() => toast.success('Promotion code applied.')).pipe(
						Effect.as(BillingTabContentMessage.AppliedPromoCode()),
					),
				onFailure: () => Effect.succeed(BillingTabContentMessage.SettledAction({ action: 'promo' })),
			}),
		),
)

type PureInput<Msg> =
	| { readonly state: 'loading' }
	| { readonly state: 'error'; readonly error: string }
	| {
			readonly state: 'loaded'
			readonly children: View.Children<Msg, never>
			readonly organizationId: string | null
			readonly rolloutDisplayState: BillingRolloutDisplayState
			readonly tier: BillingTier | null
			readonly subscriptionStatus: SubscriptionStatus
			readonly stripeCustomerId: string | null
			readonly subscriptionId: string | null
			readonly priceId: string | null
			readonly currentPeriodEnd: number | null
			readonly syncedAt: number | null
			readonly activeSeatCount: number | null
			readonly pendingInvitationCount: number | null
			readonly freeCapacity: number | null
			readonly discount: BillingDiscount | null
			readonly paymentMethod: BillingPaymentMethod | null
			readonly nextInvoice: BillingNextInvoice | null
			readonly promoCode: string
			readonly isApplyingPromoCode: boolean
			readonly promoCodeErrorMessage: string | null
			readonly onPromoCodeChange: (code: string) => NoInfer<Msg>
			readonly onApplyPromoCode: NoInfer<Msg>
	  }

const loadingView = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex items-center gap-2 text-sm text-muted-foreground py-4')
		.children(
			SyncGridAnimation(h, { variant: 'snake', size: 'sm', speed: 120 }),
			h.span.children('Loading billing info…'),
		)

const errorView = <Msg>(h: Html.H<Msg>, error: string) =>
	h.div.class('py-4').children(h.p.class('text-sm text-destructive').children(error))

const loadedView = <Msg>(h: Html.H<Msg>, props: Extract<PureInput<Msg>, { readonly state: 'loaded' }>) =>
	h.div.class('space-y-6').children(
		BillingSection(h, {
			props: {
				organizationId: props.organizationId,
				rolloutDisplayState: props.rolloutDisplayState,
				tier: props.tier,
				subscriptionStatus: props.subscriptionStatus,
				stripeCustomerId: props.stripeCustomerId,
				subscriptionId: props.subscriptionId,
				priceId: props.priceId,
				currentPeriodEnd: props.currentPeriodEnd,
				syncedAt: props.syncedAt,
				activeSeatCount: props.activeSeatCount,
				pendingInvitationCount: props.pendingInvitationCount,
				freeCapacity: props.freeCapacity,
				discount: props.discount,
				paymentMethod: props.paymentMethod,
				nextInvoice: props.nextInvoice,
			},
			slots: {
				promoCodeAction: PromoCodeSection(h, {
					code: props.promoCode,
					isApplying: props.isApplyingPromoCode,
					discount: props.discount,
					errorMessage: props.promoCodeErrorMessage,
					onCodeChange: props.onPromoCodeChange,
					onApply: props.onApplyPromoCode,
				}),
				children: ManageSubscriptionSection(h, {
					tier: props.tier,
					subscriptionStatus: props.subscriptionStatus,
					children: [
						...props.children,
						props.tier === 'starter'
							? Button(h, {
									variant: 'outline',
									element: h.a.attr('href', 'mailto:support@humanlayer.com'),
								}).children('Contact support')
							: undefined,
					],
				}),
			},
		}),
	)

// `BillingTabContentPure(h, input)`: the loading / error / loaded states of the billing tab. `children` are the action buttons; `onPromoCodeChange` and `onApplyPromoCode` are messages.
export const BillingTabContentPure = <Msg>(h: Html.H<Msg>, input: PureInput<Msg>) => {
	if (input.state === 'loading') {
		return loadingView(h)
	}
	if (input.state === 'error') {
		return errorView(h, input.error)
	}
	return loadedView(h, input)
}

const isBillingVisible = (billingPreviewEnabled: boolean) =>
	buildConfig.billingEnforcementEnabled || billingPreviewEnabled

const subscriptionStatusOf = (billing: BillingResult | null): SubscriptionStatus =>
	(billing?.data?.subscriptionStatus as SubscriptionStatus | null | undefined) ?? 'none'

const BillingTabContentDef = Html.component({
	name: 'BillingTabContent',
	model: Schema.Struct({
		visible: Schema.Boolean,
		isOrgAdmin: Schema.Boolean,
		isUserInfoLoading: Schema.Boolean,
		userInfo: Schema.NullOr(opaque<UserInfoState>()),
		billing: Schema.NullOr(opaque<BillingResult>()),
		promoCode: Schema.String,
		pending: Pending,
	}),
	message: BillingTabContentMessage,
})

// The billing settings tab. `BillingTabContent(h, { props: {} })`.
export const BillingTabContent = BillingTabContentDef.make({
	init: () => {
		const auth = hasBridge(AuthBridge) ? readBridge(AuthBridge) : null
		return {
			visible: isBillingVisible(useSettingsStore.getState().billingPreviewEnabled),
			isOrgAdmin: auth?.roles?.includes('admin') || false,
			isUserInfoLoading: auth?.isLoading ?? true,
			userInfo: null,
			billing: null,
			promoCode: '',
			pending: NONE_PENDING,
		}
	},
	update: {
		ChangedVisible: ($, { visible }) => $.evolve({ visible }),
		ChangedAdmin: ($, { isOrgAdmin, isUserInfoLoading }) => $.evolve({ isOrgAdmin, isUserInfoLoading }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedBilling: ($, { billing }) => $.evolve({ billing }),
		ChangedPromoCode: ($, { code }) => $.evolve({ promoCode: code }),
		ClickedStartCheckout: ($) =>
			$.model.pending.checkout
				? $.model
				: $.evolve({ pending: (pending) => ({ ...pending, checkout: true }) }).run(StartCheckout.make({})),
		ClickedStartUpgrade: ($) =>
			$.model.pending.upgrade
				? $.model
				: $.evolve({ pending: (pending) => ({ ...pending, upgrade: true }) }).run(StartUpgrade.make({})),
		ClickedOpenPortal: ($) =>
			$.model.pending.portal
				? $.model
				: $.evolve({ pending: (pending) => ({ ...pending, portal: true }) }).run(OpenPortal.make({})),
		ClickedResyncSeats: ($) =>
			$.model.pending.resync
				? $.model
				: $.evolve({ pending: (pending) => ({ ...pending, resync: true }) }).run(ResyncSeats.make({})),
		ClickedDowngrade: ($) =>
			$.model.pending.downgrade
				? $.model
				: $.evolve({ pending: (pending) => ({ ...pending, downgrade: true }) }).run(
						DowngradeToStarter.make({}),
					),
		ClickedApplyPromoCode: ($) => {
			const code = $.model.promoCode.trim()
			if (!code) {
				return $.model
			}
			return $.evolve({ pending: (pending) => ({ ...pending, promo: true }) }).run(ApplyPromoCode.make({ code }))
		},
		// The mutation has settled; opening the URL happens after, as the handlers awaited it once the mutation resolved.
		ReceivedUrl: ($, { action, url }) =>
			$.evolve({ pending: (pending) => ({ ...pending, [action]: false }) }).run(
				OpenExternalUrl.make({ action, url }),
			),
		SettledAction: ($, { action }) => $.evolve({ pending: (pending) => ({ ...pending, [action]: false }) }),
		AppliedPromoCode: ($) => $.evolve({ promoCode: '', pending: (pending) => ({ ...pending, promo: false }) }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'visible',
			zustandStream(useSettingsStore, (state) => state.billingPreviewEnabled).pipe(
				Stream.map((preview) =>
					BillingTabContentMessage.ChangedVisible({ visible: isBillingVisible(preview) }),
				),
			),
		),
		Subscription.make(
			'admin',
			billingAdminStream().pipe(
				Stream.map(({ isOrgAdmin, isUserInfoLoading }) =>
					BillingTabContentMessage.ChangedAdmin({ isOrgAdmin, isUserInfoLoading }),
				),
			),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(Stream.map((userInfo) => BillingTabContentMessage.ChangedUserInfo({ userInfo }))),
		),
		Subscription.make('billing-info', [model.visible && model.isOrgAdmin], ([enabled]) =>
			billingInfoStream(enabled).pipe(
				Stream.map((billing) => BillingTabContentMessage.ChangedBilling({ billing })),
			),
		),
	],
	view: (h, model) => {
		const { visible, isOrgAdmin, isUserInfoLoading, userInfo, billing, promoCode, pending } = model
		if (!visible) {
			return h.text('')
		}
		if (!isUserInfoLoading && !isOrgAdmin) {
			return errorView(
				h,
				'Only organization admins can view and manage billing. Contact an organization admin to update subscription details.',
			)
		}
		if (billing === null || billing.isLoading || isUserInfoLoading) {
			return loadingView(h)
		}
		const data = billing.data
		if (billing.error || !data) {
			return errorView(h, 'Failed to load billing information.')
		}

		const status = subscriptionStatusOf(billing)
		const shouldStartCheckout =
			status === 'none' || status === 'canceled' || data.rolloutDisplayState === 'billing_linked'
		const eligibility = getStarterDowngradeEligibility(
			data.activeSeatCount ?? null,
			data.pendingInvitationCount ?? null,
			data.freeCapacity ?? null,
		)

		const primaryBillingAction =
			data.tier === 'starter'
				? Button(h, { variant: 'outline' })
						.on('click', BillingTabContentMessage.ClickedStartUpgrade())
						.disabled(pending.upgrade)
						.children(pending.upgrade ? 'Starting upgrade...' : 'Upgrade to Pro')
				: shouldStartCheckout
					? Button(h, { variant: 'outline' })
							.on('click', BillingTabContentMessage.ClickedStartCheckout())
							.disabled(pending.checkout)
							.children(pending.checkout ? 'Starting Checkout...' : 'Start Checkout')
					: undefined

		const portalAction = data.stripeCustomerId
			? Button(h, { variant: 'outline' })
					.on('click', BillingTabContentMessage.ClickedOpenPortal())
					.disabled(pending.portal)
					.children(pending.portal ? 'Opening Portal...' : 'Open Billing Portal')
			: undefined

		const resyncSeatsAction =
			isOrgAdmin && data.subscriptionId
				? Button(h, { variant: 'outline' })
						.on('click', BillingTabContentMessage.ClickedResyncSeats())
						.disabled(pending.resync)
						.children(pending.resync ? 'Re-syncing seats...' : 'Re-sync seat count')
				: undefined

		const downgradeToStarterAction =
			data.tier === 'pro'
				? DowngradeToStarterAction(h, {
						key: 'downgrade-to-starter',
						eligibility,
						isPending: pending.downgrade,
						onDowngrade: () => BillingTabContentMessage.ClickedDowngrade(),
					})
				: undefined

		return BillingTabContentPure(h, {
			state: 'loaded',
			organizationId: userInfo?.dbOrganizationId ?? null,
			rolloutDisplayState: data.rolloutDisplayState,
			tier: data.tier ?? null,
			subscriptionStatus: status,
			stripeCustomerId: data.stripeCustomerId ?? null,
			subscriptionId: data.subscriptionId ?? null,
			priceId: data.priceId ?? null,
			currentPeriodEnd: data.currentPeriodEnd ?? null,
			syncedAt: data.syncedAt ?? null,
			activeSeatCount: data.activeSeatCount ?? null,
			pendingInvitationCount: data.pendingInvitationCount ?? null,
			freeCapacity: data.freeCapacity ?? null,
			discount: data.discount ?? null,
			paymentMethod: data.paymentMethod ?? null,
			nextInvoice: data.nextInvoice ?? null,
			promoCode,
			isApplyingPromoCode: pending.promo,
			promoCodeErrorMessage: null,
			onPromoCodeChange: (code) => BillingTabContentMessage.ChangedPromoCode({ code }),
			onApplyPromoCode: BillingTabContentMessage.ClickedApplyPromoCode(),
			children: [portalAction, primaryBillingAction, downgradeToStarterAction, resyncSeatsAction],
		})
	},
})
