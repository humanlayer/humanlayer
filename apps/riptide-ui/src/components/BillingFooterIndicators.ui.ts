import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { SubscriptionStatus } from '@humanlayer/ui/components/billing/types'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { recoveryRequired } from '@humanlayer/ui/lib/billing-recovery'
import { Schema, Stream } from 'effect'
import { Clock3, TriangleAlert } from 'lucide'

import { useBillingBannerStore } from '@/hooks/stores/billingBannerStore'
import type { BillingBannerType } from '@/hooks/stores/billingBannerStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { billingAdminStream, billingInfoStream } from '@/hooks/useBillingInfo.ui'
import { buildConfig } from '@/lib/config'

type BillingInfoResult = ReturnType<typeof billingInfoStream> extends Stream.Stream<infer A> ? A : never

const BillingFooterIndicatorsMessage = UiSchema.TaggedEnum({
	ChangedBillingPreviewEnabled: { enabled: Schema.Boolean },
	ChangedDismissedBanners: { dismissed: opaque<ReadonlySet<BillingBannerType>>() },
	ChangedOrgAdmin: { isOrgAdmin: Schema.Boolean },
	ChangedBillingInfo: { info: opaque<BillingInfoResult>() },
})

const getTrialDaysLeft = (currentPeriodEnd?: number | null): number => {
	if (!currentPeriodEnd) {
		return 0
	}

	const nowSeconds = Date.now() / 1000
	const remainingSeconds = currentPeriodEnd - nowSeconds
	return Math.max(0, Math.ceil(remainingSeconds / 86_400))
}

const FLAG_TONE_CLASSES = {
	danger: 'flex items-center gap-1 px-1.5 py-0.5 text-xs font-mono border border-destructive/30 bg-destructive/10 text-destructive',
	warning:
		'flex items-center gap-1 px-1.5 py-0.5 text-xs font-mono border border-yellow-500/30 bg-yellow-500/10 text-yellow-600 dark:text-yellow-500',
	muted: 'flex items-center gap-1 px-1.5 py-0.5 text-xs font-mono border border-border bg-background text-foreground',
} as const

const clockIcon = <Msg>(h: Html.H<Msg>) => Icon(h, 'Clock3', Clock3, { class: 'w-3 h-3' })

const alertIcon = <Msg>(h: Html.H<Msg>) => Icon(h, 'TriangleAlert', TriangleAlert, { class: 'w-3 h-3' })

const FooterFlag = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly id: string
		readonly icon: ReturnType<typeof clockIcon<Msg>>
		readonly label: string
		readonly tone: keyof typeof FLAG_TONE_CLASSES
	},
) => h.span.class(FLAG_TONE_CLASSES[input.tone]).key(input.id).children(input.icon, input.label)

// Flags for the banners you dismissed, drawn into the footer's left cluster: nothing, one flag, or several flags
// side by side. Several share a `display: contents` wrapper because a component draws one node.
// Draw it as `BillingFooterIndicators(h, { props: {} })`.
export const BillingFooterIndicators = Html.component({
	name: 'BillingFooterIndicators',
	props: Schema.Struct({}),
	model: Schema.Struct({
		billingPreviewEnabled: Schema.Boolean,
		dismissed: opaque<ReadonlySet<BillingBannerType>>(),
		isOrgAdmin: Schema.Boolean,
		info: Schema.NullOr(opaque<BillingInfoResult>()),
	}),
	message: BillingFooterIndicatorsMessage,
}).make({
	init: () => ({
		billingPreviewEnabled: useSettingsStore.getState().billingPreviewEnabled,
		dismissed: useBillingBannerStore.getState().dismissedBanners,
		isOrgAdmin: false,
		info: null,
	}),
	update: {
		ChangedBillingPreviewEnabled: ($, { enabled }) => $.evolve({ billingPreviewEnabled: enabled }),
		ChangedDismissedBanners: ($, { dismissed }) => $.evolve({ dismissed }),
		ChangedOrgAdmin: ($, { isOrgAdmin }) => $.evolve({ isOrgAdmin }),
		ChangedBillingInfo: ($, { info }) => $.evolve({ info }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'billing-preview',
			zustandStream(useSettingsStore, (state) => state.billingPreviewEnabled).pipe(
				Stream.map((enabled) => BillingFooterIndicatorsMessage.ChangedBillingPreviewEnabled({ enabled })),
			),
		),
		Subscription.make(
			'dismissed-banners',
			zustandStream(useBillingBannerStore, (state) => state.dismissedBanners).pipe(
				Stream.map((dismissed) => BillingFooterIndicatorsMessage.ChangedDismissedBanners({ dismissed })),
			),
		),
		Subscription.make(
			'org-admin',
			billingAdminStream().pipe(
				Stream.map(({ isOrgAdmin }) => isOrgAdmin),
				Stream.changes,
				Stream.map((isOrgAdmin) => BillingFooterIndicatorsMessage.ChangedOrgAdmin({ isOrgAdmin })),
			),
		),
		// `useBillingInfo({ enabled: billingVisible })` runs its query while `enabled && isOrgAdmin`.
		Subscription.make(
			'billing-info',
			[(buildConfig.billingEnforcementEnabled || model.billingPreviewEnabled) && model.isOrgAdmin],
			([enabled]) =>
				billingInfoStream(enabled).pipe(
					Stream.map((info) => BillingFooterIndicatorsMessage.ChangedBillingInfo({ info })),
				),
		),
	],
	view: (h, model) => {
		const billingVisible = buildConfig.billingEnforcementEnabled || model.billingPreviewEnabled
		const data = model.info?.data
		if (!billingVisible || model.info === null || model.info.error || !data?.rolloutDisplayState) {
			return h.text('')
		}

		const resolvedStatus = (data.subscriptionStatus as SubscriptionStatus | null | undefined) ?? 'none'
		const trialDaysLeft = getTrialDaysLeft(data.currentPeriodEnd)
		const needsRecovery = recoveryRequired(data.rolloutDisplayState, resolvedStatus)

		const flags = [
			resolvedStatus === 'trialing' && model.dismissed.has('trial')
				? FooterFlag(h, { id: 'trial', icon: clockIcon(h), label: `Trial ${trialDaysLeft}d`, tone: 'muted' })
				: undefined,
			model.dismissed.has('trial_ended') && needsRecovery
				? FooterFlag(h, { id: 'checkout', icon: alertIcon(h), label: 'Checkout Required', tone: 'danger' })
				: undefined,
			resolvedStatus === 'past_due' && model.dismissed.has('past_due')
				? FooterFlag(h, { id: 'past-due', icon: alertIcon(h), label: 'Past Due', tone: 'warning' })
				: undefined,
			resolvedStatus === 'unpaid' && model.dismissed.has('unpaid')
				? FooterFlag(h, { id: 'unpaid', icon: alertIcon(h), label: 'Unpaid', tone: 'danger' })
				: undefined,
		].filter((flag): flag is NonNullable<typeof flag> => flag !== undefined)

		const [only] = flags
		if (flags.length === 1 && only !== undefined) {
			return only
		}
		return flags.length === 0 ? h.text('') : h.div.class('contents').children(flags)
	},
})
