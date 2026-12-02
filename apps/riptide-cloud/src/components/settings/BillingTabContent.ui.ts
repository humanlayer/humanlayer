import { Command, Subscription, UiSchema, type View } from '@effect/ui'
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
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { env } from '@/env'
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
import { DowngradeToStarterAction } from '@/lib/billing/components/DowngradeToStarterAction.ui'
import { getDowngradeCapacityMessage, getStarterDowngradeEligibility } from '@/lib/billing/downgrade'

type BillingResult = Stream.Success<ReturnType<typeof billingInfoStream>>

const ACTIONS = ['checkout', 'upgrade', 'portal', 'resync', 'downgrade', 'promo'] as const
const BillingAction = Schema.Literals(ACTIONS)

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
	ChangedBilling: { billing: opaque<BillingResult>() },
	ChangedPromoCode: { code: Schema.String },
	ClickedStartCheckout: {},
	ClickedStartUpgrade: {},
	ClickedOpenPortal: {},
	ClickedResyncSeats: {},
	ClickedDowngrade: {},
	ClickedApplyPromoCode: {},
	SettledAction: { action: BillingAction },
	AppliedPromoCode: {},
})

const openInNewTab = (url: string) => Effect.try(() => window.open(url, '_blank', 'noopener,noreferrer'))

// A mutation that returns a URL: opened in a new tab once it settles; any failure is one toast.
const urlCommand = <E>(
	id: string,
	action: 'checkout' | 'upgrade' | 'portal',
	failure: string,
	run: () => Effect.Effect<{ readonly url: string }, E>,
) =>
	Command.make(id, {}, () =>
		Effect.suspend(run).pipe(
			Effect.flatMap(({ url }) => openInNewTab(url)),
			Effect.matchEffect({
				onSuccess: () => Effect.void,
				onFailure: () => Effect.sync(() => toast.error(failure)),
			}),
			Effect.as(BillingTabContentMessage.SettledAction({ action })),
		),
	)

const StartCheckout = urlCommand(
	'cloud/settings/billing/StartCheckout',
	'checkout',
	'Unable to start checkout. Please try again.',
	() => createCheckoutSession({ checkoutAttemptId: crypto.randomUUID(), client: 'cloud' }),
)

const StartUpgrade = urlCommand(
	'cloud/settings/billing/StartUpgrade',
	'upgrade',
	'Unable to start upgrade. Please try again.',
	() => startUpgrade({ checkoutAttemptId: crypto.randomUUID(), client: 'cloud' }),
)

const OpenPortal = urlCommand(
	'cloud/settings/billing/OpenPortal',
	'portal',
	'Unable to open billing portal. Please try again.',
	() => createPortalSession({ returnUrl: `${window.location.origin}/settings` }),
)

const ResyncSeats = Command.make('cloud/settings/billing/ResyncSeats', {}, () =>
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

const DowngradeToStarter = Command.make('cloud/settings/billing/DowngradeToStarter', {}, () =>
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
	'cloud/settings/billing/ApplyPromoCode',
	{ args: { code: Schema.String } },
	({ code }) =>
		Effect.suspend(() => applyPromotionCode({ code })).pipe(
			Effect.matchEffect({
				onSuccess: () =>
					Effect.sync(() => toast.success('Promotion code applied.')).pipe(
						Effect.as(BillingTabContentMessage.AppliedPromoCode()),
					),
				// The React handler swallowed the failure; the section shows no error message.
				onFailure: () => Effect.succeed(BillingTabContentMessage.SettledAction({ action: 'promo' })),
			}),
		),
)

// `BillingTabContentPure`'s props, minus the state it never owned: `children` are the action buttons; `onPromoCodeChange` and `onApplyPromoCode` are messages.
interface PureInput<Msg> {
	readonly children: View.Children<Msg, never>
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

// `BillingTabContentPure(h, input)`: the loaded billing tab.
export const BillingTabContentPure = <Msg>(h: Html.H<Msg>, input: PureInput<Msg>) =>
	h.div.class('space-y-6').children(
		BillingSection(h, {
			props: {
				rolloutDisplayState: input.rolloutDisplayState,
				tier: input.tier,
				subscriptionStatus: input.subscriptionStatus,
				stripeCustomerId: input.stripeCustomerId,
				subscriptionId: input.subscriptionId,
				priceId: input.priceId,
				currentPeriodEnd: input.currentPeriodEnd,
				syncedAt: input.syncedAt,
				activeSeatCount: input.activeSeatCount,
				pendingInvitationCount: input.pendingInvitationCount,
				freeCapacity: input.freeCapacity,
				discount: input.discount,
				paymentMethod: input.paymentMethod,
				nextInvoice: input.nextInvoice,
			},
			slots: {
				promoCodeAction: PromoCodeSection(h, {
					code: input.promoCode,
					isApplying: input.isApplyingPromoCode,
					discount: input.discount,
					errorMessage: input.promoCodeErrorMessage,
					onCodeChange: input.onPromoCodeChange,
					onApply: input.onApplyPromoCode,
				}),
				children: ManageSubscriptionSection(h, {
					tier: input.tier,
					subscriptionStatus: input.subscriptionStatus,
					children: [
						...input.children,
						input.tier === 'starter'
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

const notice = <Msg>(h: Html.H<Msg>, tone: 'text-destructive' | 'text-muted-foreground', text: string) =>
	h.p
		.class(tone === 'text-destructive' ? 'py-4 text-sm text-destructive' : 'py-4 text-sm text-muted-foreground')
		.children(text)

const isBillingVisible = (billingPreviewEnabled: boolean) => env.billingEnforcementEnabled || billingPreviewEnabled

const subscriptionStatusOf = (billing: BillingResult): SubscriptionStatus =>
	(billing.data?.subscriptionStatus as SubscriptionStatus | null | undefined) ?? 'none'

const BillingTabContentDef = Html.component({
	name: 'BillingTabContent',
	model: Schema.Struct({
		visible: Schema.Boolean,
		isOrgAdmin: Schema.Boolean,
		isUserInfoLoading: Schema.Boolean,
		billing: Schema.NullOr(opaque<BillingResult>()),
		promoCode: Schema.String,
		pending: Pending,
	}),
	message: BillingTabContentMessage,
})

// The billing settings tab. `BillingTabContent(h, { props: {} })`.
export const BillingTabContent = BillingTabContentDef.make({
	init: () => ({
		visible: isBillingVisible(useSettingsStore.getState().billingPreviewEnabled),
		isOrgAdmin: false,
		isUserInfoLoading: true,
		billing: null,
		promoCode: '',
		pending: NONE_PENDING,
	}),
	update: {
		ChangedVisible: ($, { visible }) => $.evolve({ visible }),
		ChangedAdmin: ($, { isOrgAdmin, isUserInfoLoading }) => $.evolve({ isOrgAdmin, isUserInfoLoading }),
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
		Subscription.make('billing-info', [model.visible && model.isOrgAdmin], ([enabled]) =>
			billingInfoStream(enabled).pipe(
				Stream.map((billing) => BillingTabContentMessage.ChangedBilling({ billing })),
			),
		),
	],
	view: (h, model) => {
		const { visible, isOrgAdmin, isUserInfoLoading, billing, promoCode, pending } = model
		if (!visible) {
			return h.text('')
		}
		if (!isUserInfoLoading && !isOrgAdmin) {
			return notice(
				h,
				'text-destructive',
				'Only organization admins can view and manage billing. Contact an organization admin to update subscription details.',
			)
		}
		if (billing === null || billing.isLoading || isUserInfoLoading) {
			return notice(h, 'text-muted-foreground', 'Loading billing info...')
		}
		if (billing.error) {
			return notice(h, 'text-destructive', 'Failed to load billing information.')
		}
		const data = billing.data
		if (!data) {
			return notice(h, 'text-muted-foreground', 'No billing data available.')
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
