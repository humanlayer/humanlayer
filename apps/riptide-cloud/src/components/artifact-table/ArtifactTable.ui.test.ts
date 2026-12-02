import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import type { TableArtifact } from './ArtifactTable'
import { ArtifactTable } from './ArtifactTable.ui'

const artifact = (id: string, patch: Partial<TableArtifact> = {}): TableArtifact => ({
	id,
	file_name: `${id}.md`,
	task_id: null,
	task_slug: null,
	last_updated_at: Date.UTC(2025, 0, 1),
	frontmatter: null,
	...patch,
})

const draw = (props: Parameters<typeof ArtifactTable>[1] extends { props: infer P } ? P : never) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(
			Html.component({ name: 'Demo', model: Schema.Struct({}), message: Schema.Never }).make({
				init: () => ({}),
				update: ($) => $.model,
				view: (h) =>
					ArtifactTable(h, { props, onEmit: { EnteredRow: () => undefined, LeftRow: () => undefined } }),
			}),
			{},
		),
	).then(({ html }) => html)

describe('ArtifactTable', () => {
	test('shows the loading and empty states', async () => {
		expect(await draw({ artifacts: [], isLoading: true })).toContain('Loading...')
		expect(await draw({ artifacts: [] })).toContain('No Artifacts')
	})

	test('draws a row per artifact, newest first, with the focused one marked', async () => {
		const html = await draw({
			artifacts: [
				artifact('old', { last_updated_at: 1 }),
				artifact('new', { frontmatter: '{"type":"research"}', comment_count: 3 }),
			],
			focusedArtifactId: 'new',
		})
		expect(html.indexOf('data-artifact-id="new"')).toBeLessThan(html.indexOf('data-artifact-id="old"'))
		expect(html).toContain('border-l-[var(--terminal-accent)]!')
		expect(html).toContain('>research<')
		expect(html).toContain('>3<')
	})
})
