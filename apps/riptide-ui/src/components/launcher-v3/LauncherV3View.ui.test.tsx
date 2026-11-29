import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import type { LauncherHostControlState } from './controls/LauncherHostControl'
import { LauncherHostControl } from './controls/LauncherHostControl.ui'
import { LauncherPermissionControl } from './controls/LauncherPermissionControl.ui'
import {
	LauncherTrayView as LauncherTrayViewReact,
	LauncherV3Status as LauncherV3StatusReact,
	LauncherV3Submit as LauncherV3SubmitReact,
	LauncherV3View as LauncherV3ViewReact,
	LauncherWorkflowSummary as LauncherWorkflowSummaryReact,
} from './LauncherV3View'
import {
	LauncherTrayView,
	LauncherV3Status,
	LauncherV3Submit,
	LauncherV3View,
	LauncherWorkflowSummary,
} from './LauncherV3View.ui'

const draw = (view: (h: Html.H<never>) => unknown) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(
			Html.component({ name: 'Demo', model: Schema.Struct({}), message: Schema.Never }).make({
				init: () => ({}),
				update: ($) => $.model,
				// SAFETY: the view functions under test return element builders (or undefined, drawn as nothing).
				view: (h) => h.div.children(view(h) as ReturnType<Html.H<never>['div']['children']>),
			}),
			{},
		),
	).then(({ html }) => html)

const parse = (html: string) => {
	const template = document.createElement('template')
	template.innerHTML = html
	return template.content
}

// Compare the DOM, not the serialisation: attribute order and style spelling differ and mean nothing.
const normalizeHtml = (html: string) => {
	const copy = document.createElement('div')
	copy.innerHTML = html
	for (const element of copy.querySelectorAll('*')) {
		const attributes = [...element.attributes].sort((left, right) => left.name.localeCompare(right.name))
		attributes.forEach((attribute) => element.removeAttribute(attribute.name))
		attributes.forEach((attribute) => element.setAttribute(attribute.name, attribute.value.replace(/;$/, '')))
	}
	return copy.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
}

const react = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
	renderToStaticMarkup(createElement('div', null, element))

describe('LauncherV3View ports', () => {
	test('LauncherV3Submit matches the React markup', async () => {
		for (const input of [
			{},
			{ disabled: true },
			{ submitting: true },
			{ waiting: true },
			{ submitShortcutLabel: 'Ctrl+Enter' },
		]) {
			const html = await draw((h) => LauncherV3Submit(h, input))
			expect(normalizeHtml(html)).toBe(normalizeHtml(react(createElement(LauncherV3SubmitReact, input))))
		}
	})

	test('LauncherV3Status matches the React markup', async () => {
		for (const input of [
			{ message: 'Pick a host to continue' },
			{ message: 'Waiting for a title', waiting: true },
			{ message: null },
		]) {
			const html = await draw((h) => LauncherV3Status(h, input))
			expect(normalizeHtml(html)).toBe(normalizeHtml(react(createElement(LauncherV3StatusReact, input))))
		}
	})

	test('LauncherWorkflowSummary matches the React markup', async () => {
		const html = await draw((h) => LauncherWorkflowSummary(h))
		expect(normalizeHtml(html)).toBe(normalizeHtml(react(createElement(LauncherWorkflowSummaryReact))))
	})

	test('LauncherV3View lays out its sections as the React page did', async () => {
		const section = (name: string) => createElement('p', { key: name }, name)
		for (const names of [
			[
				'identity',
				'prompt',
				'uploads',
				'agent',
				'tray',
				'host-state',
				'status',
				'progress',
				'chips',
				'drafts',
				'workspace',
			],
			['identity', 'prompt', 'agent', 'workflow-graph'],
			['prompt'],
		]) {
			const html = await draw((h) =>
				LauncherV3View(h, Object.fromEntries(names.map((name) => [name, h.p.children(name)]))),
			)
			expect(normalizeHtml(html)).toBe(
				normalizeHtml(react(createElement(LauncherV3ViewReact, null, names.map(section)))),
			)
		}
	})

	test('LauncherTrayView draws its items in the initial layout as the React tray did', async () => {
		const keys = ['permission', 'host', 'workflow']
		const component = Html.component({ name: 'TrayDemo', model: Schema.Struct({}), message: Schema.Never }).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				LauncherTrayView(h, {
					props: { keys },
					slots: {
						permission: h.p.children('permission'),
						host: h.p.children('host'),
						workflow: h.p.children('workflow'),
						submit: h.p.children('submit'),
					},
				}),
		})
		const { html } = await Effect.runPromise(HtmlServer.renderToHtml(component, {}))
		const expected = react(
			createElement(
				LauncherTrayViewReact,
				null,
				[...keys, 'submit'].map((name) => createElement('p', { key: name }, name)),
			),
		)
		// The kit gives the overflow trigger the id and the dialog link it needs to find its popup, which Radix generated.
		const withoutKitIds = html.replace(/ data-dialog-trigger="[^"]*"/, '').replace(/ id="[^"]*"/, '')
		expect(normalizeHtml(`<div>${withoutKitIds}</div>`)).toBe(normalizeHtml(expected))
	})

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
