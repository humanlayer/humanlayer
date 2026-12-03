import { zustandStream } from '@humanlayer/ui/runtime/store'
import { Stream } from 'effect'

import { env } from '@/env'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { initialIntegrationCapabilities, integrationCapabilitiesStream } from '@/hooks/useIntegrationCapabilities'
import { type CapabilitiesState, isBillingVisibleFor } from '@/lib/integration-capabilities'

/**
 * Returns true when billing UI surfaces should be visible, from the build flag and the preview
 * toggle alone. Prefer `billingVisibleStream` below in components: only it also hides
 * billing when the server reports that Stripe is not set up.
 *
 * Billing is visible when:
 * - Billing enforcement is enabled in the build (production/dev deployments), OR
 * - The user has opted into the local billing preview toggle
 */
export function isBillingVisible(): boolean {
	return env.billingEnforcementEnabled || useSettingsStore.getState().billingPreviewEnabled
}

const billingVisibleFrom = (previewEnabled: boolean, capabilities: CapabilitiesState) =>
	isBillingVisibleFor({
		enforcementEnabled: env.billingEnforcementEnabled,
		previewEnabled,
		billingConfigured: capabilities.status === 'known' ? capabilities.capabilities.billing : undefined,
	})

// Asks the server only when the answer could change the result: the build flag or the preview toggle wants billing.
const wantsBilling = (previewEnabled: boolean) => env.billingEnforcementEnabled || previewEnabled

// `useBillingVisible()` as a Stream: the build flag or the preview toggle, and never when the server reports that
// Stripe is not set up on this deployment. Start the Model field at `initialBillingVisible()`.
//   Subscription.make('billing-visible', billingVisibleStream().pipe(Stream.map((visible) => Message.ChangedBillingVisible({ visible }))))
export const billingVisibleStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (state) => state.billingPreviewEnabled).pipe(
		Stream.switchMap((previewEnabled) =>
			integrationCapabilitiesStream(wantsBilling(previewEnabled)).pipe(
				Stream.map((capabilities) => billingVisibleFrom(previewEnabled, capabilities)),
			),
		),
		Stream.changes,
	)

// What `useBillingVisible()` returned on its first render.
export const initialBillingVisible = (): boolean => {
	const previewEnabled = useSettingsStore.getState().billingPreviewEnabled
	return billingVisibleFrom(previewEnabled, initialIntegrationCapabilities(wantsBilling(previewEnabled)))
}
