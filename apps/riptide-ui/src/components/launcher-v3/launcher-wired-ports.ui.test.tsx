import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, test } from 'vitest'

import { LauncherWorktreeTimingControl } from './controls/LauncherWorktreeTimingControlWired.ui'

const parse = (html: string) => {
	const template = document.createElement('template')
	template.innerHTML = html
	return template.content
}

describe('launcher-v3 wired ports', () => {
	test('LauncherWorktreeTimingControl lists the three timings and checks the current one', async () => {
		const { html } = await Effect.runPromise(
			HtmlServer.renderToHtml(LauncherWorktreeTimingControl, {
				value: 'later',
				repositoryCount: 2,
				worktreeOptionsDisabled: true,
			}),
		)
		const root = parse(html)
		expect(root.querySelector('[data-slot="dropdown-menu-label"]')?.textContent).toBe(
			'When should the workspace be created?',
		)
		const items = [...root.querySelectorAll('[data-slot="dropdown-menu-radio-item"]')]
		expect(items.map((item) => item.textContent)).toEqual([
			'Worktrees nowCreate before the first session',
			'Worktrees laterCreate before implementation',
			'No worktreesUse the selected directory',
		])
		expect(items.map((item) => item.getAttribute('data-state'))).toEqual(['unchecked', 'checked', 'unchecked'])
		expect(items.map((item) => item.hasAttribute('data-disabled'))).toEqual([true, true, false])
		expect(root.querySelector('[data-slot="dropdown-menu-content"]')?.getAttribute('aria-label')).toBe(
			'Workspace timing',
		)
	})
})
