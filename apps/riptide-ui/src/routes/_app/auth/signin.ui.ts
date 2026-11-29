import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { shouldUseSystemBrowser } from '@/hooks/use-browser-auth'
import { browserSignIn } from '@/hooks/use-browser-auth.ui'
import { captureException } from '@/integrations/sentry/sentry'
import { logger } from '@/lib/logger'

/**
 * Check if we're returning from a failed OAuth attempt.
 * This prevents infinite redirect loops when OAuth fails.
 */
function hasOAuthError(): boolean {
	const searchParams = new URLSearchParams(window.location.search)
	// Check for common OAuth error indicators
	return (
		searchParams.has('error') ||
		searchParams.has('error_description') ||
		// Also check if we have code/state params that might have failed processing
		(searchParams.has('code') && !searchParams.has('access_token'))
	)
}

/**
 * Get OAuth error message from URL params
 */
function getOAuthError(): string | null {
	const searchParams = new URLSearchParams(window.location.search)
	const error = searchParams.get('error')
	const errorDescription = searchParams.get('error_description')

	if (errorDescription) {
		return errorDescription
	}
	if (error) {
		return `Authentication error: ${error}`
	}
	return null
}

/**
 * Clear OAuth params from URL to prevent stale state
 */
function clearOAuthParams() {
	const url = new URL(window.location.href)
	url.searchParams.delete('code')
	url.searchParams.delete('state')
	url.searchParams.delete('error')
	url.searchParams.delete('error_description')
	window.history.replaceState({}, '', url.toString())
}

/**
 * Auto sign-in fires at most once per browsing session. A failed OAuth callback
 * lands back on this page with fresh component state, so component state alone
 * would relaunch the browser on every bounce and loop forever.
 */
const AUTO_SIGN_IN_ATTEMPTED_KEY = 'riptide:auto-sign-in-attempted'

// `useSessionStorage` (@uidotdev/usehooks) kept the flag as JSON under the key.
const readAutoSignInAttempted = (): boolean => {
	try {
		const raw = window.sessionStorage.getItem(AUTO_SIGN_IN_ATTEMPTED_KEY)
		return raw !== null && Boolean(JSON.parse(raw))
	} catch {
		return false
	}
}

const writeAutoSignInAttempted = () => {
	try {
		window.sessionStorage.setItem(AUTO_SIGN_IN_ATTEMPTED_KEY, JSON.stringify(true))
	} catch {
		// Without storage the flag lives only in the Model.
	}
}

const SigninPageMessage = UiSchema.TaggedEnum({
	ChangedAuthLoading: { isLoading: Schema.Boolean },
	ClickedTryAgain: {},
	FailedSignIn: {},
})

const SignInArgs = {
	context: Schema.optional(Schema.String),
	organizationId: Schema.optional(Schema.String),
	retry: Schema.Boolean,
}

const ClearOAuthParams = Command.make('app/auth/ClearOAuthParams', { args: {} }, () =>
	Effect.sync(clearOAuthParams).pipe(Effect.as(Component.noop)),
)

const SignIn = Command.make('app/auth/SignIn', { args: SignInArgs }, ({ context, organizationId, retry }) =>
	Effect.gen(function* () {
		if (retry) {
			clearOAuthParams()
		} else {
			writeAutoSignInAttempted()
		}
		logger.info(retry ? '[Signin] Retrying sign in' : '[Signin] Signing in...', { context, organizationId })
		return yield* browserSignIn({ context, organizationId }).pipe(
			Effect.tapError(({ cause: err }) =>
				Effect.sync(() => {
					logger.error('[Signin] Failed to sign in:', err)
					captureException(err instanceof Error ? err : new Error(String(err)), {
						tags: { action: 'signIn' },
					})
				}),
			),
			Effect.match({
				onSuccess: () => Component.noop,
				onFailure: () => SigninPageMessage.FailedSignIn(),
			}),
		)
	}),
)

// Opens the sign-in once per browsing session (unless the page came back from a failed OAuth callback), and again on "Try again".
export const SigninPage = Html.component({
	name: 'SigninPage',
	props: Schema.Struct({
		context: Schema.optional(Schema.String),
		organizationId: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({
		isLoading: Schema.Boolean,
		isRedirecting: Schema.Boolean,
		hasAttemptedAutoSignIn: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: SigninPageMessage,
}).make({
	init: ($) => {
		const error =
			getOAuthError() ?? (hasOAuthError() ? 'Authentication failed. Please try signing in again.' : null)
		const step = $.set({
			isLoading: true,
			isRedirecting: false,
			hasAttemptedAutoSignIn: readAutoSignInAttempted(),
			error,
		})
		// Clear stale OAuth params from the URL on mount if there was an error
		return error === null ? step : step.run(ClearOAuthParams.make({}))
	},
	update: {
		ChangedAuthLoading: ($, { isLoading }) => {
			const { isRedirecting, hasAttemptedAutoSignIn, error } = $.model
			// Don't auto-redirect while redirecting, loading, after a first attempt this session or with an error
			if (isRedirecting || isLoading || hasAttemptedAutoSignIn || error !== null) {
				return $.evolve({ isLoading })
			}
			const { context, organizationId } = $.props
			return $.evolve({ isLoading, hasAttemptedAutoSignIn: true, isRedirecting: true }).run(
				SignIn.make({ context, organizationId, retry: false }),
			)
		},
		ClickedTryAgain: ($) => {
			const { context, organizationId } = $.props
			return $.evolve({ error: null, isRedirecting: true }).run(
				SignIn.make({ context, organizationId, retry: true }),
			)
		},
		FailedSignIn: ($) => $.evolve({ error: 'Failed to open sign-in. Please try again.', isRedirecting: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'auth-loading',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ isLoading }) => isLoading),
				Stream.changes,
				Stream.map((isLoading) => SigninPageMessage.ChangedAuthLoading({ isLoading })),
			),
		),
	],
	view: (h, model) =>
		h.div.class('flex h-screen items-center justify-center bg-background').children(
			h.div.class('text-center max-w-md px-4').children(
				model.error
					? h.div
							.class('space-y-4')
							.children(
								h.p.class('text-destructive').children(model.error),
								Button(h, { variant: 'secondary' })
									.on('click', SigninPageMessage.ClickedTryAgain())
									.children('Try again'),
							)
					: [
							SyncGridAnimation(h, {
								variant: 'snake',
								speed: 120,
								class: 'mx-auto w-8 text-primary',
							}),
							h.p
								.class('mt-4 text-muted-foreground')
								.children(
									shouldUseSystemBrowser()
										? 'Opening browser for sign in...'
										: 'Redirecting to sign in...',
									' ',
								),
							Button(h, { variant: 'secondary', class: 'mt-4', type: 'button' })
								.on('click', SigninPageMessage.ClickedTryAgain())
								.children('Try again'),
						],
			),
		),
})
