import type { Html } from '@effect/ui/html'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { MarkdownRenderer } from '@humanlayer/ui/components/markdown-renderer.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { ChevronDown } from 'lucide'

export function getThinkingText(event: ConversationEvent): string {
	const content = event.content ?? ''
	if (content.startsWith('<thinking>')) {
		const end = content.indexOf('</thinking>')
		const body = end === -1 ? content.slice('<thinking>'.length) : content.slice('<thinking>'.length, end)
		return body.trim()
	}
	return content.trim()
}

// A single "Thinking for N seconds" line whose header matches the MobileToolGroup header typography. Tapping toggles the
// full thinking content, which stays deliberately dimmer than assistant text.
// Draw it as `MobileThinkingRow(h, { event, durationSeconds, isStreaming, isExpanded, onToggleExpand: ToggledThinking() })`.
export const MobileThinkingRow = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly event: ConversationEvent
		/** Seconds spent thinking, or null when not derivable. */
		readonly durationSeconds: number | null
		/** True while this is the last event and the thinking may still be streaming. */
		readonly isStreaming: boolean
		readonly isExpanded: boolean
		readonly onToggleExpand: Msg
	},
) => {
	const { event, durationSeconds, isStreaming, isExpanded, onToggleExpand } = input
	// Duration suffix is trivially removable: drop the ` for … second(s)` tail to get a bare "Thinking" label.
	const label =
		durationSeconds != null && durationSeconds > 0
			? `Thinking for ${durationSeconds} second${durationSeconds === 1 ? '' : 's'}`
			: isStreaming
				? 'Thinking…'
				: 'Thinking'
	const text = getThinkingText(event)

	return h.div.class('bg-background').children(
		h.button
			.attr('type', 'button')
			.class(
				cn(
					'flex min-h-[44px] w-full items-center gap-2 border-0 bg-transparent px-4 text-left text-inherit cursor-pointer',
					'hover:bg-accent/5 active:bg-accent/10 transition-colors',
				),
			)
			.on('click', onToggleExpand)
			.children(
				Icon(h, 'ChevronDown', ChevronDown, {
					class: cn(
						'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
						!isExpanded && '-rotate-90',
					),
				}),
				h.span.class('text-xs font-medium text-muted-foreground truncate').children(label),
			),
		isExpanded &&
			text &&
			h.div
				.class('pl-[2.1rem] pr-4 pb-3 text-xs italic text-muted-foreground/80 [&_p]:mb-1 [&_pre]:mb-1')
				.children(MarkdownRenderer(h, { props: { content: text } })),
	)
}
