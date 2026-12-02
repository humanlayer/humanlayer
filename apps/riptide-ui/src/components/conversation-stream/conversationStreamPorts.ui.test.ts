import { Html, HtmlServer } from '@effect/ui/html'
import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { ConversationEventErrorFallback } from './ConversationEventErrorFallback.ui'
import { NextStepButton } from './NextStepButton.ui'

const draw = (view: (h: Html.H<never>) => ReturnType<Html.H<never>['div']['children']>) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(
			Html.component({ name: 'Demo', model: Schema.Struct({}), message: Schema.Never }).make({
				init: () => ({}),
				update: ($) => $.model,
				view: (h) => view(h),
			}),
			{},
		),
	).then(({ html }) => html)

describe('ConversationEventErrorFallback', () => {
	test('names the tool and shows the error message for a tool call event', async () => {
		const event = { id: 'e1', eventType: 'tool_call', toolName: 'ApplyPatch', createdAt: new Date() } as const
		const error = new Error('FileDiff: Provided patch must contain exactly 1 file diff')
		const html = await draw((h) => h.div.children(ConversationEventErrorFallback(h, { error, event })))
		expect(html).toContain('ApplyPatch')
		expect(html).toContain('failed to render')
		expect(html).toContain(error.message)
	})

	test('falls back to a generic label without an event', async () => {
		const html = await draw((h) => h.div.children(ConversationEventErrorFallback(h, { error: new Error('boom') })))
		expect(html).toContain('Event')
		expect(html).toContain('boom')
	})
})

const suggestion: NextStepSuggestion = {
	extraction: { type: 'next_step_found', nextStepType: 'plan' },
	// SAFETY: the buttons read only `extraction`.
} as NextStepSuggestion

describe('NextStepButton', () => {
	test('draws the button with its shortcut when enabled', async () => {
		const html = await draw((h) =>
			h.div.children(
				NextStepButton(h, { suggestion, eventId: 'evt-1', onProceed: undefined as never, isFocused: true }),
			),
		)
		expect(html).toContain('data-next-step-button')
		expect(html).toContain('Shift+Enter')
	})

	test('hides the shortcut when disabled and draws nothing without a next step', async () => {
		const html = await draw((h) =>
			h.div.children(
				NextStepButton(h, {
					suggestion,
					eventId: 'evt-1',
					onProceed: undefined as never,
					isFocused: false,
					disabled: true,
					labelOverride: 'Go',
				}),
			),
		)
		expect(html).toContain('disabled')
		expect(html).not.toContain('Shift+Enter')
		const none = await draw((h) =>
			h.div.children(
				NextStepButton(h, {
					suggestion: { extraction: { type: 'no_next_step' } } as NextStepSuggestion,
					eventId: 'e',
					onProceed: undefined as never,
					isFocused: false,
				}),
			),
		)
		expect(none).not.toContain('data-next-step-button')
	})
})
