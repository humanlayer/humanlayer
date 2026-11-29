import type { Html } from '@effect/ui/html'
import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import { Button } from '@humanlayer/ui/components/button.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { ArrowRight } from 'lucide'

import { getNextStepButtonLabel } from '@/utils/next-step-labels'

// `onProceed` is the message the click sends. The React button also called `event.stopPropagation()`: the kit's handlers cannot, so a caller whose ancestor listens for clicks must ignore the click it sent.
// Returns `undefined` when the suggestion has no next step, as the React component returned null.
export const NextStepButton = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly suggestion: NextStepSuggestion
		readonly eventId: string
		readonly onProceed: Msg
		readonly isFocused: boolean
		readonly variant?: 'loud-success-cta' | 'outline' | undefined
		readonly labelOverride?: string | undefined
		readonly disabled?: boolean | undefined
	},
) => {
	const { suggestion, eventId, onProceed, isFocused, variant, labelOverride, disabled } = input
	if (suggestion.extraction.type !== 'next_step_found') {
		return undefined
	}

	return h.div
		.class('flex gap-2 mt-3')
		.attr('data-next-step-button', eventId)
		.children(
			Button(h, { variant: variant ?? 'loud-success-cta', class: 'h-auto py-0.5 px-2 text-xs' })
				.attr('data-focused', String(isFocused))
				.disabled(disabled === true)
				.on('click', () => onProceed)
				.children(
					labelOverride ?? getNextStepButtonLabel(suggestion.extraction.nextStepType),
					Icon(h, 'ArrowRight', ArrowRight, { class: 'h-3 w-3 ml-1' }),
					disabled === true
						? undefined
						: KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('⌘+Shift+Enter'),
				),
		)
}
