import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import * as Sentry from '@sentry/react'
import { Cause, Effect } from 'effect'
import type * as AsyncResult from 'effect/reactivity/AsyncResult'
import { AlertCircle, RefreshCw } from 'lucide'

import { ErrorDetails } from '@/components/ErrorDetails.ui'
import { logger } from '@/lib/logger'

export type SentryErrorBoundaryVariant = 'default' | 'session-detail' | 'response-editor' | 'markdown' | 'artifact'

// `SentryErrorBoundary` without a class: a failing child shows its `fallback` and reports to its parent's `onFailure`.
// Wrap the content as a child component and pass both:
//   Content(h, {
//     key: `content-${model.attempt}`, props, onEmit,
//     fallback: sentryErrorBoundaryFallback(h, { variant: 'artifact', onReset: ClickedResetBoundary() }),
//     onFailure: (failure) => FailedContent({ failure }),
//   })
// then run `reportSentryErrorBoundary({ failure, variant: 'artifact', componentName: 'ArtifactViewer' })` as a Command
// from that message. `onReset` is the message for `handleReset`: where React cleared its error state, change the
// child's key (a counter in the Model) so it mounts fresh; where `handleRefresh` was given, call it from that message
// instead, and pass `hasRefreshHandler: true` so the variants that only offered a button then show it.
// A custom `fallback` prop needs no helper: pass your own function as the child's `fallback`.

const failureError = (failure: AsyncResult.Failure<never, unknown>): Error => {
	const squashed = Cause.squash(failure.cause)
	return squashed instanceof Error ? squashed : new Error(String(squashed))
}

// What the boundary rendered once its content threw: the variant's fallback, in the content's place.
export const sentryErrorBoundaryFallback =
	<Msg>(
		h: Html.H<Msg>,
		input: {
			readonly variant?: SentryErrorBoundaryVariant | undefined
			readonly onReset: Msg
			readonly hasRefreshHandler?: boolean | undefined
			readonly refreshButtonText?: string | undefined
		},
	) =>
	(failure: AsyncResult.Failure<never, unknown>) =>
		SentryErrorFallback(h, { ...input, error: failureError(failure) })

// The fallback markup of one variant, for a given error.
export const SentryErrorFallback = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly variant?: SentryErrorBoundaryVariant | undefined
		readonly error: Error
		readonly onReset: Msg
		readonly hasRefreshHandler?: boolean | undefined
		readonly refreshButtonText?: string | undefined
	},
) => {
	const { error, onReset, hasRefreshHandler = false, refreshButtonText } = input
	const reset = () => onReset
	switch (input.variant) {
		case 'session-detail':
			return h.div.class('flex flex-col items-center justify-center p-8 gap-4').children(
				h.h2.class('text-lg font-semibold text-destructive').children('Something went wrong'),
				h.p.class('text-sm text-muted-foreground').children(error.message || 'An unexpected error occurred'),
				hasRefreshHandler
					? Button(h, { variant: 'outline' })
							.on('click', reset)
							.children(refreshButtonText || 'Refresh')
					: undefined,
			)

		case 'response-editor':
			return h.div.class('flex flex-col gap-2 p-3 text-sm text-muted-foreground').children(
				h.div.class('flex items-center justify-between').children(
					h.div
						.class('flex items-center gap-2')
						.children(
							Icon(h, 'AlertCircle', AlertCircle, { class: 'w-4 h-4' }),
							h.span.children('Editor unavailable'),
						),
					hasRefreshHandler
						? Button(h, { variant: 'outline', size: 'sm', class: 'h-6 text-xs' })
								.on('click', reset)
								.children(refreshButtonText || 'Refresh')
						: undefined,
				),
				h.div.class('text-xs text-destructive').children(error.message),
			)

		case 'markdown':
			return h.div.class('space-y-2').children(
				h.div.class('flex items-center justify-between').children(
					h.span.class('text-destructive text-sm').children('Failed to render content'),
					hasRefreshHandler
						? Button(h, { variant: 'outline', size: 'sm', class: 'h-6 text-xs' })
								.on('click', reset)
								.children(refreshButtonText || 'Refresh')
						: undefined,
				),
				h.div.class('text-muted-foreground text-xs').children('Raw content shown below:'),
				h.pre
					.class(
						'mt-2 p-2 bg-background-alt border border-border text-muted-foreground text-sm overflow-auto max-h-40',
					)
					.children(error.message || 'Content unavailable'),
			)

		case 'artifact':
			return h.div.class('flex flex-col items-center justify-center p-8 gap-3 text-center').children(
				Icon(h, 'AlertCircle', AlertCircle, { class: 'w-8 h-8 text-destructive' }),
				h.h2.class('text-base font-semibold text-destructive').children("Couldn't display this artifact"),
				h.p
					.class('text-sm text-muted-foreground max-w-md')
					.children('Something went wrong while rendering this artifact. The error has been reported.'),
				Button(h, { variant: 'outline', size: 'sm', class: 'gap-2' })
					.on('click', reset)
					.children(Icon(h, 'RefreshCw', RefreshCw, { class: 'w-4 h-4' }), refreshButtonText || 'Try Again'),
			)

		default:
			return h.div.class('flex flex-col items-center justify-center min-h-[50vh] p-8 text-center').children(
				Icon(h, 'AlertCircle', AlertCircle, { class: 'w-16 h-16 text-red-500 mb-4' }),
				h.h1.class('text-2xl font-bold mb-2').children('Something went wrong'),
				h.p
					.class('text-muted-foreground mb-6 max-w-md')
					.children(
						"An unexpected error occurred. The error has been reported and we'll investigate the issue.",
					),
				Button(h, { class: 'gap-2' })
					.on('click', reset)
					.children(Icon(h, 'RefreshCw', RefreshCw, { class: 'w-4 h-4' }), 'Try Again'),
				ErrorDetails(h, { props: { error } }),
			)
	}
}

// `componentDidCatch`: the log line and the Sentry report, with the component name and variant as context.
// A failure carries no component stack, so none is sent.
export const reportSentryErrorBoundary = (input: {
	readonly failure: AsyncResult.Failure<never, unknown>
	readonly variant?: SentryErrorBoundaryVariant | undefined
	readonly componentName?: string | undefined
}): Effect.Effect<void> =>
	Effect.sync(() => {
		const error = failureError(input.failure)
		const componentName = input.componentName || 'Unknown'
		const variant = input.variant || 'default'

		const logMessage = variant === 'default' ? 'React Error Boundary caught error:' : `${componentName} Error:`

		logger.error(logMessage, error)

		// Never include component props or state, only the error stack. Consent is checked in beforeSend.
		Sentry.captureException(error, {
			tags: {
				errorBoundary: true,
				errorBoundaryVariant: variant,
				componentName,
			},
		})
	})
