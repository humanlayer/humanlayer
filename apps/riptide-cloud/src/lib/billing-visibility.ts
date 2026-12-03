import { env } from '@/env'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

/**
 * Returns true when billing UI surfaces should be visible, from the build flag and the preview
 * toggle alone. Prefer `billingVisibleStream` (billing-visibility.ui) in components: only it also hides
 * billing when the server reports that Stripe is not set up.
 *
 * Billing is visible when:
 * - Billing enforcement is enabled in the build (production/dev deployments), OR
 * - The user has opted into the local billing preview toggle
 */
export function isBillingVisible(): boolean {
	return env.billingEnforcementEnabled || useSettingsStore.getState().billingPreviewEnabled
}
