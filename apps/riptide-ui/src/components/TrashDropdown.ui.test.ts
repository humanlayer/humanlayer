import { Html, HtmlServer } from '@effect/ui/html'
import { Schema } from 'effect'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'

import { TrashDropdown } from './TrashDropdown.ui'

const artifact = (id: string, fileName: string): TaskArtifact => ({
	id,
	file_name: fileName,
	task_id: 't1',
	task_slug: null,
	last_updated_at: null,
	resource_owner_user_id: null,
	share_key: null,
	share_enabled: null,
})

const Host = Html.component({
	name: 'TrashDropdownHost',
	props: Schema.Struct({ count: Schema.Number }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		TrashDropdown(h, {
			artifacts: Array.from({ length: h.props.count }, (_, index) => artifact(`a${index}`, `file-${index}.md`)),
			onArtifactClick: () => {
				throw new Error('not clicked')
			},
			parent: h.div.class('mt-2 flex items-center justify-end'),
		}),
})

const render = (count: number) =>
	Effect.runPromise(HtmlServer.renderToHtml(Host, { count }).pipe(Effect.map(({ html }) => html)))

it('draws nothing without deleted artifacts', async () => {
	expect(await render(0)).not.toContain('data-slot')
})

it('draws the trash button in the given parent, with its menu and tooltip', async () => {
	const html = await render(2)
	expect(html).toContain('mt-2 flex items-center justify-end')
	expect(html).toContain('<span class="sr-only">Deleted artifacts</span>')
	expect(html).toContain('Deleted Artifacts')
	expect(html).toContain('lucide-trash-2')
	expect(html).toContain('aria-haspopup="menu"')
	expect(html).toContain('data-slot="tooltip-trigger"')
})
