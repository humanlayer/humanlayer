import { Html, HtmlServer } from '@effect/ui/html'
import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import { Effect, Schema } from 'effect'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { ConversationEventErrorFallback as ConversationEventErrorFallbackReact } from './ConversationEventErrorFallback'
import { ConversationEventErrorFallback } from './ConversationEventErrorFallback.ui'
import { NextStepButton as NextStepButtonReact } from './NextStepButton'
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

// Compare the DOM, not the serialisation: attribute order means nothing.
const normalize = (html: string) => {
	const template = document.createElement('template')
	template.innerHTML = html
	for (const element of template.content.querySelectorAll('*')) {
		const attributes = [...element.attributes].sort((left, right) => left.name.localeCompare(right.name))
		attributes.forEach((attribute) => element.removeAttribute(attribute.name))
		attributes.forEach((attribute) => element.setAttribute(attribute.name, attribute.value))
	}
	return template.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
}

describe('ConversationEventErrorFallback', () => {
	test('matches the React markup with a tool call event', async () => {
		const event = { id: 'e1', eventType: 'tool_call', toolName: 'ApplyPatch', createdAt: new Date() } as const
		const error = new Error('FileDiff: Provided patch must contain exactly 1 file diff')
		const html = await draw((h) => h.div.children(ConversationEventErrorFallback(h, { error, event })))
		const react = renderToStaticMarkup(
			createElement('div', null, createElement(ConversationEventErrorFallbackReact, { error, event })),
		)
		expect(normalize(html)).toBe(normalize(react))
	})

	test('matches the React markup without an event', async () => {
		const error = new Error('boom')
		const html = await draw((h) => h.div.children(ConversationEventErrorFallback(h, { error })))
		const react = renderToStaticMarkup(
			createElement('div', null, createElement(ConversationEventErrorFallbackReact, { error })),
		)
		expect(normalize(html)).toBe(normalize(react))
	})
})

const suggestion: NextStepSuggestion = {
	extraction: { type: 'next_step_found', nextStepType: 'plan' },
	// SAFETY: the buttons read only `extraction`.
} as NextStepSuggestion

describe('NextStepButton', () => {
	test('matches the React markup when enabled', async () => {
		const html = await draw((h) =>
			h.div.children(
				NextStepButton(h, { suggestion, eventId: 'evt-1', onProceed: undefined as never, isFocused: true }),
			),
		)
		const react = renderToStaticMarkup(
			createElement(
				'div',
				null,
				createElement(NextStepButtonReact, {
					suggestion,
					eventId: 'evt-1',
					onProceed: () => undefined,
					isFocused: true,
				}),
			),
		)
		expect(normalize(html)).toBe(normalize(react))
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
