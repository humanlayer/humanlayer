import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { PastDueBanner } from '@humanlayer/ui/components/billing/banners/past-due-banner.ui'
import { SubscriptionProblemBanner } from '@humanlayer/ui/components/billing/banners/subscription-problem-banner.ui'
import { TrialBannerTransient } from '@humanlayer/ui/components/billing/banners/trial-banner-transient.ui'
import { TrialEndedBanner } from '@humanlayer/ui/components/billing/banners/trial-ended-banner.ui'
import type { SubscriptionStatus } from '@humanlayer/ui/components/billing/types'
import { Button } from '@humanlayer/ui/components/button.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { recoveryRequired } from '@humanlayer/ui/lib/billing-recovery'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { getBillingCheckoutClient } from '@/domains/billing/checkout-client'
import type { BillingBannerType } from '@/hooks/stores/billingBannerStore'
import { useBillingBannerStore } from '@/hooks/stores/billingBannerStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import {
	billingAdminStream,
	billingInfoStream,
	createCheckoutSession,
	createPortalSession,
} from '@/hooks/useBillingInfo.ui'
import { buildConfig } from '@/lib/config'
import { hasMacWindowControls, MAC_WINDOW_CONTROLS_INSET_CLASS } from '@/lib/tauri-chrome'
import { openExternal } from '@/lib/url-opener'

type BillingInfoResult = ReturnType<typeof billingInfoStream> extends Stream.Stream<infer A> ? A : never

const BillingBannerName = Schema.Literals(['trial', 'trial_ended', 'past_due', 'unpaid'])

const BillingBannerRailMessage = UiSchema.TaggedEnum({
	ChangedBillingPreviewEnabled: { enabled: Schema.Boolean },
	ChangedDismissedBanners: { dismissed: opaque<ReadonlySet<BillingBannerType>>() },
	ChangedBillingAdmin: { isOrgAdmin: Schema.Boolean, isUserInfoLoading: Schema.Boolean },
	ChangedBillingInfo: { info: opaque<BillingInfoResult>() },
	ClickedStartCheckout: {},
	ClickedOpenPortal: {},
	ClickedDismissBanner: { banner: BillingBannerName },
	SucceededCreateCheckoutSession: { url: Schema.String },
	FailedCreateCheckoutSession: {},
	SucceededCreatePortalSession: { url: Schema.String },
	FailedCreatePortalSession: {},
})

const CHECKOUT_FAILED_MESSAGE = 'Unable to start checkout. Please try again.'
const PORTAL_FAILED_MESSAGE = 'Unable to open billing portal. Please try again.'

const getTrialDaysLeft = (currentPeriodEnd?: number | null): number => {
	if (!currentPeriodEnd) {
		return 0
	}

	const nowSeconds = Date.now() / 1000
	const remainingSeconds = currentPeriodEnd - nowSeconds
	return Math.max(0, Math.ceil(remainingSeconds / 86_400))
}

// `createCheckoutSession.mutateAsync(...)`, run from a click on "Start Checkout".
const CreateCheckoutSession = Command.make('app/billing/CreateCheckoutSession', { args: {} }, () =>
	Effect.suspend(() =>
		createCheckoutSession({ checkoutAttemptId: crypto.randomUUID(), client: getBillingCheckoutClient() }),
	).pipe(
		Effect.match({
			onSuccess: (result) => BillingBannerRailMessage.SucceededCreateCheckoutSession({ url: result.url }),
			onFailure: () => BillingBannerRailMessage.FailedCreateCheckoutSession(),
		}),
	),
)

// `createPortalSession.mutateAsync({ returnUrl })`, run from a click on "Open Billing Portal".
const CreatePortalSession = Command.make('app/billing/CreatePortalSession', { args: {} }, () =>
	Effect.suspend(() => createPortalSession({ returnUrl: `${window.location.origin}/sessions` })).pipe(
		Effect.match({
			onSuccess: (result) => BillingBannerRailMessage.SucceededCreatePortalSession({ url: result.url }),
			onFailure: () => BillingBannerRailMessage.FailedCreatePortalSession(),
		}),
	),
)

// `await openExternal(url)`, with the toast the handler's `catch` showed.
const OpenBillingUrl = Command.make(
	'app/billing/OpenBillingUrl',
	{ args: { url: Schema.String, failureMessage: Schema.String } },
	({ url, failureMessage }) =>
		Effect.tryPromise({ try: () => openExternal(url), catch: () => failureMessage }).pipe(
			Effect.tapError((message) => Effect.sync(() => toast.error(message))),
			Effect.ignore,
			Effect.as(Component.noop),
		),
)

const ShowBillingError = Command.make(
	'app/billing/ShowBillingError',
	{ args: { message: Schema.String } },
	({ message }) => Effect.sync(() => toast.error(message)).pipe(Effect.as(Component.noop)),
)

const DismissBillingBanner = Command.make(
	'app/billing/DismissBillingBanner',
	{ args: { banner: BillingBannerName } },
	({ banner }) => Effect.sync(() => useBillingBannerStore.getState().dismiss(banner)).pipe(Effect.as(Component.noop)),
)

// The billing banners above the app: trial, past due, unpaid and "trial ended". Nothing, one banner, or two banners
// that share a `display: contents` wrapper, because a component draws one node.
// Draw it as `BillingBannerRail(h, { props: {} })`.
export const BillingBannerRail = Html.component({
	name: 'BillingBannerRail',
	props: Schema.Struct({}),
	model: Schema.Struct({
		billingPreviewEnabled: Schema.Boolean,
		dismissed: opaque<ReadonlySet<BillingBannerType>>(),
		isOrgAdmin: Schema.Boolean,
		isUserInfoLoading: Schema.Boolean,
		info: Schema.NullOr(opaque<BillingInfoResult>()),
		startingCheckout: Schema.Boolean,
		openingPortal: Schema.Boolean,
	}),
	message: BillingBannerRailMessage,
}).make({
	init: () => ({
		billingPreviewEnabled: useSettingsStore.getState().billingPreviewEnabled,
		dismissed: useBillingBannerStore.getState().dismissedBanners,
		isOrgAdmin: false,
		isUserInfoLoading: true,
		info: null,
		startingCheckout: false,
		openingPortal: false,
	}),
	update: {
		ChangedBillingPreviewEnabled: ($, { enabled }) => $.evolve({ billingPreviewEnabled: enabled }),
		ChangedDismissedBanners: ($, { dismissed }) => $.evolve({ dismissed }),
		ChangedBillingAdmin: ($, { isOrgAdmin, isUserInfoLoading }) => $.evolve({ isOrgAdmin, isUserInfoLoading }),
		ChangedBillingInfo: ($, { info }) => $.evolve({ info }),
		ClickedStartCheckout: ($) =>
			$.model.startingCheckout
				? $.model
				: $.evolve({ startingCheckout: true }).run(CreateCheckoutSession.make({})),
		ClickedOpenPortal: ($) =>
			$.model.openingPortal ? $.model : $.evolve({ openingPortal: true }).run(CreatePortalSession.make({})),
		ClickedDismissBanner: ($, { banner }) => $.run(DismissBillingBanner.make({ banner })),
		SucceededCreateCheckoutSession: ($, { url }) =>
			$.evolve({ startingCheckout: false }).run(
				OpenBillingUrl.make({ url, failureMessage: CHECKOUT_FAILED_MESSAGE }),
			),
		FailedCreateCheckoutSession: ($) =>
			$.evolve({ startingCheckout: false }).run(ShowBillingError.make({ message: CHECKOUT_FAILED_MESSAGE })),
		SucceededCreatePortalSession: ($, { url }) =>
			$.evolve({ openingPortal: false }).run(OpenBillingUrl.make({ url, failureMessage: PORTAL_FAILED_MESSAGE })),
		FailedCreatePortalSession: ($) =>
			$.evolve({ openingPortal: false }).run(ShowBillingError.make({ message: PORTAL_FAILED_MESSAGE })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'billing-preview',
			zustandStream(useSettingsStore, (state) => state.billingPreviewEnabled).pipe(
				Stream.map((enabled) => BillingBannerRailMessage.ChangedBillingPreviewEnabled({ enabled })),
			),
		),
		Subscription.make(
			'dismissed-banners',
			zustandStream(useBillingBannerStore, (state) => state.dismissedBanners).pipe(
				Stream.map((dismissed) => BillingBannerRailMessage.ChangedDismissedBanners({ dismissed })),
			),
		),
		Subscription.make(
			'billing-admin',
			billingAdminStream().pipe(
				Stream.map(({ isOrgAdmin, isUserInfoLoading }) =>
					BillingBannerRailMessage.ChangedBillingAdmin({ isOrgAdmin, isUserInfoLoading }),
				),
			),
		),
		// `useBillingInfo({ enabled: billingVisible })` runs its query while `enabled && isOrgAdmin`.
		Subscription.make(
			'billing-info',
			[(buildConfig.billingEnforcementEnabled || model.billingPreviewEnabled) && model.isOrgAdmin],
			([enabled]) =>
				billingInfoStream(enabled).pipe(
					Stream.map((info) => BillingBannerRailMessage.ChangedBillingInfo({ info })),
				),
		),
	],
	view: (h, model) => {
		const billingVisible = buildConfig.billingEnforcementEnabled || model.billingPreviewEnabled
		const data = model.info?.data
		const { isOrgAdmin } = model
		if (
			!billingVisible ||
			model.info === null ||
			model.info.error ||
			model.isUserInfoLoading ||
			!data?.rolloutDisplayState
		) {
			return h.text('')
		}

		const resolvedStatus = (data.subscriptionStatus as SubscriptionStatus | null | undefined) ?? 'none'
		const trialDaysLeft = getTrialDaysLeft(data.currentPeriodEnd)
		const needsRecovery = recoveryRequired(data.rolloutDisplayState, resolvedStatus)

		const recoveryCheckoutAction =
			isOrgAdmin && needsRecovery
				? [
						Button(h, { size: 'xs', variant: 'secondary' })
							.on('click', BillingBannerRailMessage.ClickedStartCheckout())
							.disabled(model.startingCheckout)
							.children(model.startingCheckout ? 'Starting Checkout...' : 'Start Checkout'),
					]
				: []

		const portalAction = isOrgAdmin
			? [
					Button(h, { size: 'xs', variant: 'secondary' })
						.on('click', BillingBannerRailMessage.ClickedOpenPortal())
						.disabled(model.openingPortal)
						.children(model.openingPortal ? 'Opening Portal...' : 'Open Billing Portal'),
				]
			: []

		const showTrialBanner = resolvedStatus === 'trialing' && !model.dismissed.has('trial')
		const showPastDueBanner = resolvedStatus === 'past_due' && !model.dismissed.has('past_due')
		const showUnpaidBanner = resolvedStatus === 'unpaid' && !model.dismissed.has('unpaid')
		const showRecoveryBanner = needsRecovery && !model.dismissed.has('trial_ended')
		const bannerClassName = hasMacWindowControls() ? MAC_WINDOW_CONTROLS_INSET_CLASS : undefined

		const banners = [
			showTrialBanner
				? TrialBannerTransient(h, {
						class: bannerClassName,
						daysLeft: trialDaysLeft,
						isOrgAdmin,
						action: portalAction,
						onDismiss: BillingBannerRailMessage.ClickedDismissBanner({ banner: 'trial' }),
					}).key('trial')
				: undefined,
			showPastDueBanner
				? PastDueBanner(h, {
						class: bannerClassName,
						isOrgAdmin,
						action: portalAction,
						onDismiss: BillingBannerRailMessage.ClickedDismissBanner({ banner: 'past_due' }),
					}).key('past_due')
				: undefined,
			showUnpaidBanner
				? SubscriptionProblemBanner(h, {
						class: bannerClassName,
						title: 'Subscription unpaid',
						description: 'Billing is unresolved. Update billing details to restore full access.',
						isOrgAdmin,
						action: portalAction,
						tone: 'destructive',
						onDismiss: BillingBannerRailMessage.ClickedDismissBanner({ banner: 'unpaid' }),
					}).key('unpaid')
				: undefined,
			showRecoveryBanner
				? TrialEndedBanner(h, {
						class: bannerClassName,
						isOrgAdmin,
						action: recoveryCheckoutAction,
						onDismiss: BillingBannerRailMessage.ClickedDismissBanner({ banner: 'trial_ended' }),
					}).key('trial_ended')
				: undefined,
		].filter((banner): banner is NonNullable<typeof banner> => banner !== undefined)

		const [only] = banners
		if (banners.length === 1 && only !== undefined) {
			return only
		}
		return banners.length === 0 ? h.text('') : h.div.class('contents').children(banners)
	},
})
