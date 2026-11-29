import { Clock, Effect } from 'effect'
import { toast } from 'sonner'

import { mutate, readApi } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

// `useDismissOnboardingAction()`'s returned function, for a Command body: reuse the existing server preference;
// clearing it (`dismissed = false`) reopens onboarding without resetting milestones. It never fails: the mutation's
// `onError` restores the setting and toasts, as the hook's did.
export const dismissOnboarding = (dismissed = true): Effect.Effect<void> =>
	Effect.gen(function* () {
		const dismissedAt = dismissed ? yield* Clock.currentTimeMillis : null
		const api = readApi().queryClient
		yield* mutate(
			api.auth.user.settings.update.mutationOptions({
				onMutate: (input) => {
					const settings = useSettingsStore.getState()
					const previous = settings.onboardingDismissedAt
					settings.setOnboardingDismissedAt(input.onboardingDismissedAt ?? null)
					settings.markMutationInFlight()
					return { previous }
				},
				onSuccess: (data) => {
					useSettingsStore.setState({ _lastMutationAt: 0 })
					useSettingsStore.getState().applyServerSettings(data)
				},
				onError: (_error, _input, context) => {
					useSettingsStore.setState({ onboardingDismissedAt: context?.previous ?? null, _lastMutationAt: 0 })
					toast.error('Could not save onboarding preference. Please try again.')
				},
			}),
			{ onboardingDismissedAt: dismissedAt },
		)
	}).pipe(Effect.ignore)
