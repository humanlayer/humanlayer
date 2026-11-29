import type { Html } from '@effect/ui/html'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { formatCompactRelativeTime } from '@humanlayer/ui/lib/time-format'
import { TriangleAlert } from 'lucide'

/**
 * Full error row replacing the entire ConversationEventRow when content fails to render.
 * Renders its own row chrome with the alert icon and red-tinted background.
 */
export const ConversationEventErrorFallback = <Msg>(
	h: Html.H<Msg>,
	input: { readonly error: { readonly message: string }; readonly event?: Partial<ConversationEvent> | undefined },
) => {
	const { error, event } = input
	const toolName = event?.toolName
	const contextLabel = toolName || (event?.eventType ? `${event.eventType} event` : 'Event')

	return h.div
		.class(
			'group p-4 transition-colors duration-200 border-l-2 border-l-[var(--terminal-error)] bg-[var(--terminal-error)]/10',
		)
		.children(
			h.div.class('flex items-start gap-4').children(
				h.div.class('flex-1 min-w-0').children(
					h.div.class('flex items-baseline gap-2').children(
						h.span.class('text-sm align-middle relative top-[1px]').children(
							Icon(h, 'TriangleAlert', TriangleAlert, {
								class: 'w-4 h-4 text-[var(--terminal-error)]',
							}),
						),
						h.div
							.class('flex-1 min-w-0 space-y-1')
							.children(
								h.div
									.class('flex items-baseline gap-2')
									.children(
										h.span
											.class('text-sm font-semibold text-[var(--terminal-error)]')
											.children(contextLabel),
										h.span
											.class('text-sm text-[var(--terminal-error)]')
											.children('failed to render'),
									),
								h.div
									.class('text-sm text-[var(--terminal-error)] font-mono flex items-start gap-1')
									.children(
										h.span.class('text-[var(--terminal-error)]/50').children('⎿'),
										h.span.class('break-all').children(error.message),
									),
							),
					),
				),
				event?.createdAt
					? h.div
							.class('flex items-center gap-2 flex-shrink-0')
							.children(
								h.span
									.class('text-xs text-muted-foreground/60')
									.children(formatCompactRelativeTime(event.createdAt)),
							)
					: undefined,
			),
		)
}
