import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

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

describe('TasksEmptyState', () => {
	test('draws the empty copy without a create button', async () => {
		const html = await draw((h) => h.div.children(TasksEmptyState(h)))
		expect(html).toContain('No tasks yet')
		expect(html).toContain('Create a task to organize your sessions')
		expect(html).not.toContain('<button')
	})

	test('draws the create button with its hotkey hint', async () => {
		const html = await draw((h) => h.div.children(TasksEmptyState(h, { onCreateTask: () => undefined as never })))
		expect(html).toContain('<button')
		expect(html).toContain('Create Task')
		expect(html).toContain('<kbd')
	})
})
