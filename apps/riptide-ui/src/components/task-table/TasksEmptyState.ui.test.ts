import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { TasksEmptyState as TasksEmptyStateReact } from './TasksEmptyState'
import { TasksEmptyState } from './TasksEmptyState.ui'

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

describe('TasksEmptyState', () => {
	test('matches the React markup without a create button', async () => {
		const html = await draw((h) => h.div.children(TasksEmptyState(h)))
		const react = renderToStaticMarkup(createElement('div', null, createElement(TasksEmptyStateReact)))
		expect(normalize(html)).toBe(normalize(react))
		expect(html).not.toContain('<button')
	})

	test('matches the React markup with a create button', async () => {
		const html = await draw((h) => h.div.children(TasksEmptyState(h, { onCreateTask: () => undefined as never })))
		const react = renderToStaticMarkup(
			createElement('div', null, createElement(TasksEmptyStateReact, { onCreateTask: () => undefined })),
		)
		expect(normalize(html)).toBe(normalize(react))
		expect(html).toContain('Create Task')
	})
})
