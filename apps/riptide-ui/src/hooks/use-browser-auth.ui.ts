import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { useAuth } from '@workos-inc/authkit-react'
import { Data, Effect } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { logger } from '@/lib/logger'
import { openExternal } from '@/lib/url-opener'
import { isElectron, isTauri } from '@/lib/utils'

/** The signed-in user AuthKit reports (what `useBrowserAuth().user` was). */
export type BrowserAuthUser = ReturnType<typeof useAuth>['user']

export type BrowserAuthSignInOptions = {
	context?: string
	organizationId?: string
}

/**
 * Returns true if auth should open in system browser (Tauri Pro builds)
 */
export function shouldUseSystemBrowser(): boolean {
	return (isTauri() || isElectron()) && !import.meta.env.DEV
}

// `useBrowserAuth()`'s auth data (user, isLoading, organizationId...): the AuthKit value now and after each change.
// Its `signIn` and `switchOrganization` are the Effects below, `openExternal` and `shouldUseSystemBrowser` the same
// functions the hook returned.
export const browserAuthStream = () => bridgeStream(AuthBridge)

// What AuthKit or the system browser rejected with.
export class BrowserAuthError extends Data.TaggedError('BrowserAuthError')<{ readonly cause: unknown }> {}

const inApp = <A>(run: () => Promise<A>) =>
	Effect.tryPromise({ try: run, catch: (cause) => new BrowserAuthError({ cause }) })

// `signIn` of the hook, for a Command body: system browser in packaged builds, in-app redirect otherwise, and the
// in-app sign-in when opening the browser fails.
export const browserSignIn = (options?: BrowserAuthSignInOptions) =>
	Effect.suspend(() => {
		const { signIn, getSignInUrl } = readBridge(AuthBridge)
		const useSystemBrowser = shouldUseSystemBrowser()
		logger.info('[BrowserAuth] Starting sign-in', {
			organizationId: options?.organizationId,
			hasContext: !!options?.context,
			shouldUseSystemBrowser: useSystemBrowser,
		})
		if (!useSystemBrowser) {
			logger.info('[BrowserAuth] Redirecting in-app with AuthKit')
			return inApp(() => signIn(options))
		}
		return inApp(async () => {
			const url = await getSignInUrl(options)
			logger.info('[BrowserAuth] Opening sign-in in system browser:', url)
			await openExternal(url)
		}).pipe(
			Effect.catch(({ cause: error }) =>
				Effect.suspend(() => {
					logger.error('[BrowserAuth] Failed to open sign-in in browser, falling back to in-app:', error)
					return inApp(() => signIn(options))
				}),
			),
		)
	})

// `switchOrganization` of the hook, for a Command body.
export const browserSwitchOrganization = (options: { organizationId: string }) =>
	Effect.suspend(() => {
		const { switchToOrganization, getSignInUrl } = readBridge(AuthBridge)
		if (!shouldUseSystemBrowser()) {
			return inApp(() => switchToOrganization(options))
		}
		return inApp(async () => {
			const url = await getSignInUrl({ organizationId: options.organizationId })
			logger.info('[BrowserAuth] Opening org switch in system browser:', url)
			await openExternal(url)
		}).pipe(
			Effect.catch(({ cause: error }) =>
				Effect.suspend(() => {
					logger.error('[BrowserAuth] Failed to open org switch in browser, falling back to in-app:', error)
					return inApp(() => switchToOrganization(options))
				}),
			),
		)
	})
