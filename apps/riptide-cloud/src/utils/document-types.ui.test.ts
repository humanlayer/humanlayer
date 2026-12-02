import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import { DocumentTypeBadge } from './document-types.ui'

const draw = (type: Parameters<typeof DocumentTypeBadge>[1]['type']) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(
			Html.component({ name: 'Demo', model: Schema.Struct({}), message: Schema.Never }).make({
				init: () => ({}),
				update: ($) => $.model,
				view: (h) => h.div.children(DocumentTypeBadge(h, { type })),
			}),
			{},
		),
	).then(({ html }) => html)

describe('DocumentTypeBadge', () => {
	test('shortens verbose types and tints with the phase colour', async () => {
		const html = await draw('design-discussion')
		expect(html).toContain('>design<')
		expect(html).toContain('data-slot="badge"')
		expect(html).toContain('var(--terminal-accent-alt)')
	})
})
