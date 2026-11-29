import type { Html } from '@effect/ui/html'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { captureException } from '@sentry/react'
import { Cause, Effect } from 'effect'
import type * as AsyncResult from 'effect/reactivity/AsyncResult'

import { logger } from '@/lib/logger'

import { ConversationEventErrorFallback } from './ConversationEventErrorFallback.ui'

// `ConversationEventRenderBoundary` without a class: a failing child shows its `fallback` and reports to its
// parent's `onFailure`. Wrap the content (not the whole row) as a child component and pass both:
//   ConversationEventRow(h, {
//     key, props, onEmit,
//     fallback: conversationEventRenderFallback(h, event),
//     onFailure: (failure) => FailedRenderEvent({ failure }),
//   })
// then run `reportConversationEventRenderError({ event, failure })` as a Command from that message.

// What the boundary rendered once its content threw: the whole error row, in the content's place.
export const conversationEventRenderFallback =
	<Msg>(h: Html.H<Msg>, event: ConversationEvent) =>
	(failure: AsyncResult.Failure<never, unknown>) =>
		ConversationEventErrorFallback(h, { error: failureError(failure), event })

const failureError = (failure: AsyncResult.Failure<never, unknown>): Error => {
	const squashed = Cause.squash(failure.cause)
	return squashed instanceof Error ? squashed : new Error(String(squashed))
}

// `componentDidCatch`: the log line and the Sentry report, with the event as context.
export const reportConversationEventRenderError = (input: {
	readonly event: ConversationEvent
	readonly failure: AsyncResult.Failure<never, unknown>
	readonly componentName?: string | undefined
}): Effect.Effect<void> =>
	Effect.sync(() => {
		const { event, failure, componentName = 'ConversationEventRow.content' } = input
		const error = failureError(failure)

		logger.error(`${componentName} render error:`, error, {
			eventId: event.id,
			eventType: event.eventType,
			toolName: event.toolName,
		})

		captureException(error, {
			contexts: {
				conversationEvent: {
					eventId: event.id,
					eventType: event.eventType,
					toolName: event.toolName,
					sessionId: event.sessionId,
				},
			},
			tags: {
				errorBoundary: true,
				errorBoundaryVariant: 'conversation-event',
				componentName,
				eventType: event.eventType,
				toolName: event.toolName || undefined,
			},
		})
	})
