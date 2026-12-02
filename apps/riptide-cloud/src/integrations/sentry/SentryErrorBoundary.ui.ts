import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import * as Sentry from '@sentry/react'
import { Cause, Effect } from 'effect'
import type * as AsyncResult from 'effect/reactivity/AsyncResult'
import { AlertCircle, RefreshCw } from 'lucide'

// `SentryErrorBoundary` without a class: a failing child shows its `fallback` and reports to its parent's `onFailure`.
// Wrap the content as a child component and pass both:
//   Content(h, {
//     key: `content-${model.attempt}`, props, onEmit,
//     fallback: sentryErrorBoundaryFallback(h, { onReset: ClickedResetBoundary() }),
//     onFailure: (failure) => FailedContent({ failure }),
//   })
// then run `reportSentryErrorBoundary({ failure, componentName: 'Page' })` as a Command from that message.
// `onReset` is the message for `handleReset`: where React cleared its error state, change the child's key (a counter in
// the Model) so it mounts fresh. A custom `fallback` prop needs no helper: pass your own function as the child's `fallback`.

const failureError = (failure: AsyncResult.Failure<never, unknown>): Error => {
	const squashed = Cause.squash(failure.cause)
	return squashed instanceof Error ? squashed : new Error(String(squashed))
}

// What the boundary rendered once its content threw, in the content's place.
export const sentryErrorBoundaryFallback =
	<Msg>(h: Html.H<Msg>, input: { readonly onReset: Msg }) =>
	(failure: AsyncResult.Failure<never, unknown>) =>
		SentryErrorFallback(h, { ...input, error: failureError(failure) })

// The default fallback markup. `error` is not shown, as in the React version.
export const SentryErrorFallback = <Msg>(h: Html.H<Msg>, input: { readonly error: Error; readonly onReset: Msg }) =>
	h.div.class('flex flex-col items-center justify-center min-h-[50vh] p-8 text-center').children(
		Icon(h, 'AlertCircle', AlertCircle, { class: 'w-16 h-16 text-red-500 mb-4' }),
		h.h1.class('text-2xl font-bold mb-2').children('Something went wrong'),
		h.p
			.class('text-muted-foreground mb-6 max-w-md')
			.children("An unexpected error occurred. The error has been reported and we'll investigate the issue."),
		Button(h, { class: 'gap-2' })
			.on('click', () => input.onReset)
			.children(Icon(h, 'RefreshCw', RefreshCw, { class: 'w-4 h-4' }), 'Try Again'),
	)

// `componentDidCatch`: the log line and the Sentry report, with the component name as context.
// A failure carries no component stack, so none is sent.
export const reportSentryErrorBoundary = (input: {
	readonly failure: AsyncResult.Failure<never, unknown>
	readonly componentName?: string | undefined
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const error = failureError(input.failure)
		const componentName = input.componentName || 'Unknown'
		return Effect.logError('React Error Boundary caught error:', error).pipe(
			Effect.andThen(
				Effect.sync(() => {
					// Never include component props or state, only the error stack.
					Sentry.captureException(error, { tags: { errorBoundary: true, componentName } })
				}),
			),
		)
	})
