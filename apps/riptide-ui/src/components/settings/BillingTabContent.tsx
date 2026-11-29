import { BillingSection } from '@humanlayer/ui/components/billing/billing-section'
import { ManageSubscriptionSection } from '@humanlayer/ui/components/billing/manage-subscription-section'
import { PromoCodeSection } from '@humanlayer/ui/components/billing/promo-code-section'
import type {
	BillingDiscount,
	BillingNextInvoice,
	BillingPaymentMethod,
	BillingRolloutDisplayState,
	BillingTier,
	SubscriptionStatus,
} from '@humanlayer/ui/components/billing/types'
import { Button } from '@humanlayer/ui/components/button'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { ReactNode } from 'react'

import { BillingTabContent as BillingTabContentUi } from './BillingTabContent.ui'

export type BillingTabContentPureProps =
	| { state: 'loading' }
	| { state: 'error'; error: string }
	| {
			state: 'loaded'
			children: ReactNode
			organizationId: string | null
			rolloutDisplayState: BillingRolloutDisplayState
			tier: BillingTier | null
			subscriptionStatus: SubscriptionStatus
			stripeCustomerId: string | null
			subscriptionId: string | null
			priceId: string | null
			currentPeriodEnd: number | null
			syncedAt: number | null
			activeSeatCount: number | null
			pendingInvitationCount: number | null
			freeCapacity: number | null
			discount: BillingDiscount | null
			paymentMethod: BillingPaymentMethod | null
			nextInvoice: BillingNextInvoice | null
			promoCode: string
			isApplyingPromoCode: boolean
			promoCodeErrorMessage: string | null
			onPromoCodeChange: (code: string) => void
			onApplyPromoCode: () => void
	  }

export function BillingTabContentPure(props: BillingTabContentPureProps) {
	if (props.state === 'loading') {
		return (
			<div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
				<SyncGridAnimation variant="snake" size="sm" speed={120} />
				<span>Loading billing info…</span>
			</div>
		)
	}

	if (props.state === 'error') {
		return (
			<div className="py-4">
				<p className="text-sm text-destructive">{props.error}</p>
			</div>
		)
	}

	const {
		children,
		organizationId,
		rolloutDisplayState,
		tier,
		subscriptionStatus,
		stripeCustomerId,
		subscriptionId,
		priceId,
		currentPeriodEnd,
		syncedAt,
		activeSeatCount,
		pendingInvitationCount,
		freeCapacity,
		discount,
		paymentMethod,
		nextInvoice,
		promoCode,
		isApplyingPromoCode,
		promoCodeErrorMessage,
		onPromoCodeChange,
		onApplyPromoCode,
	} = props

	return (
		<div className="space-y-6">
			<BillingSection
				organizationId={organizationId}
				rolloutDisplayState={rolloutDisplayState}
				tier={tier}
				subscriptionStatus={subscriptionStatus}
				stripeCustomerId={stripeCustomerId}
				subscriptionId={subscriptionId}
				priceId={priceId}
				currentPeriodEnd={currentPeriodEnd}
				syncedAt={syncedAt}
				activeSeatCount={activeSeatCount}
				pendingInvitationCount={pendingInvitationCount}
				freeCapacity={freeCapacity}
				discount={discount}
				paymentMethod={paymentMethod}
				nextInvoice={nextInvoice}
				promoCodeAction={
					<PromoCodeSection
						code={promoCode}
						isApplying={isApplyingPromoCode}
						discount={discount}
						errorMessage={promoCodeErrorMessage}
						onCodeChange={onPromoCodeChange}
						onApply={onApplyPromoCode}
					/>
				}
			>
				<ManageSubscriptionSection tier={tier} subscriptionStatus={subscriptionStatus}>
					{children}
					{tier === 'starter' ? (
						<Button variant="outline" asChild>
							<a href="mailto:support@humanlayer.com">Contact support</a>
						</Button>
					) : null}
				</ManageSubscriptionSection>
			</BillingSection>
		</div>
	)
}

export function BillingTabContent() {
	return <Island component={BillingTabContentUi} props={{}} />
}
