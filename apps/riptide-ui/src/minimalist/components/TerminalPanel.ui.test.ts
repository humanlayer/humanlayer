import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { TerminalPanel } from './TerminalPanel.ui'

const render = (dark: boolean) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(TerminalPanel, { storageKey: 'task-1', directory: '/Users/me/code/app', dark }).pipe(
			Effect.map(({ html }) => html),
		),
	)

it('draws the dock the React panel drew: resize edge, header, and the shell hidden until it loads', async () => {
	const html = await render(false)
	expect(html).toContain('<section class="term" style="height:260px" aria-label="Terminal">')
	expect(html).toContain('role="separator"')
	expect(html).toContain('aria-label="Resize terminal"')
	expect(html).toContain('aria-valuenow="260"')
	expect(html).toContain('<span class="t">Terminal</span>')
	expect(html).toContain('title="/Users/me/code/app"')
	expect(html).toContain('>~/code/app</span>')
	expect(html).toContain('aria-label="Restart terminal"')
	expect(html).toMatch(
		/aria-label="Close terminal"[^>]*title="Close terminal [^"]*"|title="Close terminal [^"]*"[^>]*aria-label="Close terminal"/,
	)
	expect(html).toContain('<div class="term-view" style="background:#f7f7f8">')
	expect(html).toContain('<div class="term-xterm" style="visibility:hidden">')
})

it('takes the dark theme colors', async () => {
	expect(await render(true)).toContain('<div class="term-view" style="background:#1f1f1f">')
})
