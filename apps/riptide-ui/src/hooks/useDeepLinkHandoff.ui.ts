import { Effect } from 'effect'
import { toast } from 'sonner'

import { navigate } from '@/effect-ui/router.ui'
import { isTauri } from '@/lib/utils'

// `useDeepLinkHandoff` as a decision and a Command. Keep the last attempted target in the Model (the hook's
// `attemptedTargetRef`, initially null). When `deep`, `path` or the user's id changes, ask `planDeepLinkHandoff`; when
// it returns a target, store it as the attempted one and run `openInNativeApp(target)`.
//   userId: `readBridge(AuthBridge).user?.id` (or `bridgeStream(AuthBridge)` in a Subscription)
//   rawSearch: `window.location.search`, read when the inputs are read, as the hook read it on render
export const planDeepLinkHandoff = (input: {
	path: string
	deep: boolean | undefined
	rawSearch: string
	userId: string | null | undefined
	attemptedTarget: string | null
}): string | null => {
	if (!input.deep) {
		return null
	}
	if (isTauri()) {
		return null
	}
	if (!input.userId) {
		return null
	}
	const target = `${input.path}${input.rawSearch}`
	return input.attemptedTarget === target ? null : target
}

// The effect's body once a target is planned: toast, hand the route to the custom scheme, and drop `deep` from the URL.
export const openInNativeApp = (target: string): Effect.Effect<void> =>
	Effect.suspend(() => {
		const scheme = import.meta.env.VITE_PUBLIC_DEEP_LINK_SCHEME || 'riptide'
		toast.info('Opening in native app...', { duration: 3000 })
		window.location.href = `${scheme}://${target}`

		return navigate({
			// SAFETY: the route's search type is not known here, as with the hook's `useNavigate()` without a route.
			search: ((prev: Record<string, unknown>) => ({ ...prev, deep: undefined })) as never,
			replace: true,
		})
	})
