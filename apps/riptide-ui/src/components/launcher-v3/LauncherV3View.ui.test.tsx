import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, test } from 'vitest'

import { LauncherHostControl, type LauncherHostControlState } from './controls/LauncherHostControl.ui'
import { LauncherPermissionControl } from './controls/LauncherPermissionControl.ui'

const parse = (html: string) => {
	const template = document.createElement('template')
	template.innerHTML = html
	return template.content
}

describe('LauncherV3View ports', () => {
	test('LauncherPermissionControl draws the bypass toggle and the mode button', async () => {
		const { html } = await Effect.runPromise(
			HtmlServer.renderToHtml(LauncherPermissionControl, {
				permissionsMode: 'auto',
				unavailableReasons: {},
				idPrefix: 'p',
			}),
		)
		const root = parse(html).firstElementChild
		expect(root?.className).toBe('flex items-center gap-1 text-foreground')
		expect(root?.querySelector('button[aria-label="Bypass permissions"]')?.getAttribute('aria-pressed')).toBe(
			'false',
		)
		expect(root?.querySelector('button[aria-label="Permission mode"]')).not.toBeNull()
	})

	test('LauncherPermissionControl locks both buttons while a constraint holds', async () => {
		const { html } = await Effect.runPromise(
			HtmlServer.renderToHtml(LauncherPermissionControl, {
				permissionsMode: 'bypass',
				unavailableReasons: { default: 'CodeLayer sessions always bypass permissions' },
				idPrefix: 'p',
			}),
		)
		const root = parse(html)
		expect(root.querySelector('button[aria-label="Bypass permissions"]')?.hasAttribute('disabled')).toBe(true)
		expect(root.querySelector('button[aria-label="Bypass permissions"]')?.getAttribute('aria-pressed')).toBe('true')
		expect(root.querySelector('button[aria-label="Permission mode"]')?.hasAttribute('disabled')).toBe(true)
	})

	test('LauncherHostControl titles its trigger by state', async () => {
		const trigger = async (state: LauncherHostControlState, selectedHostId: string | null = null) => {
			const { html } = await Effect.runPromise(
				HtmlServer.renderToHtml(LauncherHostControl, { isDesktopApp: true, selectedHostId, state }),
			)
			return parse(html).querySelector('button[aria-label="Host"]')
		}
		const loading = await trigger({ status: 'loading' })
		expect(loading?.getAttribute('aria-busy')).toBe('true')
		expect(loading?.getAttribute('title')).toBe('Loading hosts')
		const empty = await trigger({ status: 'empty' })
		expect(empty?.getAttribute('title')).toBe('No host online')
		expect(empty?.className).toContain('text-destructive')
		const available = await trigger(
			{ status: 'available', hosts: [{ id: 'local', label: 'This Mac', isLocal: true }] },
			'local',
		)
		expect(available?.getAttribute('aria-busy')).toBe('false')
		expect(available?.getAttribute('title')).toBe('This Mac')
		expect(available?.textContent).toContain('This Mac')
	})
})
