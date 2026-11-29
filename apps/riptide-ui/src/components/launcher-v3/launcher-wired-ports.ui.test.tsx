import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { useForm } from 'react-hook-form'
import { describe, expect, test } from 'vitest'

import { resolveWorkspaceReadState } from '@/modules/launcher-v3/launcher-v3-workspace'

import {
	LauncherWorkspaceDrawerWired as LauncherWorkspaceDrawerWiredReact,
	LauncherWorktreeTimingControl as LauncherWorktreeTimingControlReact,
} from './controls/LauncherWorktreeTimingControlWired'
import {
	LauncherWorkspaceDrawerWired,
	LauncherWorktreeTimingControl,
	type LauncherV3Workspace,
} from './controls/LauncherWorktreeTimingControlWired.ui'
import { LauncherProgressWired as LauncherProgressWiredReact } from './progress/LauncherProgressWired'
import { LauncherProgressWired } from './progress/LauncherProgressWired.ui'
import { LauncherAttachmentChipsWired as LauncherAttachmentChipsWiredReact } from './prompt/LauncherAttachmentChipsWired'
import { LauncherAttachmentChipsWired } from './prompt/LauncherAttachmentChipsWired.ui'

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
const normalize = (root: Element) => {
	const copy = document.createElement('div')
	copy.innerHTML = root.outerHTML
	for (const element of copy.querySelectorAll('*')) {
		// The sync grid draws a random phase per render; the collapsible kit adds its own state attributes and size variables.
		for (const name of ['data-closed', 'data-open']) {
			element.removeAttribute(name)
		}
		const kept = (element.getAttribute('style') ?? '')
			.split(';')
			.filter((rule) => rule.trim() !== '' && !/^\s*(animation-delay|--collapsible-panel)/.test(rule))
		if (kept.length === 0) {
			element.removeAttribute('style')
		} else {
			element.setAttribute('style', kept.join(';'))
		}
		const attributes = [...element.attributes].sort((left, right) => left.name.localeCompare(right.name))
		attributes.forEach((attribute) => element.removeAttribute(attribute.name))
		attributes.forEach((attribute) => element.setAttribute(attribute.name, attribute.value.replace(/;$/, '')))
	}
	return copy.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
}

const normalizeHtml = (html: string) => normalize(parse(`<div>${html}</div>`).firstElementChild as Element)

// Radix and the kit each generate their own ids and aria wiring.
const withoutGeneratedIds = (element: Element | null) => {
	for (const name of ['id', 'data-menu-trigger', 'aria-controls']) {
		element?.removeAttribute(name)
	}
	return element
}

const noop = () => {}

const workspaceOf = (overrides: Partial<LauncherV3Workspace> = {}): LauncherV3Workspace => ({
	directory: '/work',
	hostId: 'host-1',
	isColocated: true,
	isInsideGitRepository: true,
	timing: 'now',
	readState: resolveWorkspaceReadState({
		directory: '/work',
		repoContent: JSON.stringify({ repos: [{ localPath: '.' }, { localPath: '../api', description: 'The API' }] }),
		localContent: null,
	}),
	selection: { excludedLocalPaths: new Set<string>(), defaultLaunchRepositoryLocalPath: '.' },
	projection: { kind: 'not-now' },
	projectForTaskSlug: () => ({ kind: 'not-now' }),
	...overrides,
})

describe('launcher-v3 wired ports', () => {
	test('LauncherProgressWired matches the React markup', async () => {
		const steps = [
			{ id: 'a', name: 'Prepare launch', status: 'success' },
			{ id: 'b', name: 'Create task', status: 'running' },
			{ id: 'c', name: 'Confirm task and session sync', status: 'pending' },
		] as const
		for (const recovery of [
			null,
			{ kind: 'uncertain-persistence', message: 'Could not confirm the task.' },
			{ kind: 'definite-failure', message: 'Task creation failed.' },
		] as const) {
			const operations = { steps, recovery, onRetry: noop, onSkip: noop, onReset: noop }
			const html = await draw((h) =>
				LauncherProgressWired(h, {
					operations,
					onRetry: undefined as never,
					onSkip: undefined as never,
					onReset: undefined as never,
				}),
			)
			const react = renderToStaticMarkup(
				createElement('div', null, createElement(LauncherProgressWiredReact, { operations })),
			)
			expect(normalizeHtml(html)).toBe(normalizeHtml(react))
		}
	})

	test('LauncherAttachmentChipsWired matches the React markup', async () => {
		const ticket = { provider: 'linear', ticketId: 'ENG-1', name: 'Fix it' } as const
		const attachments = [{ fileName: 'a.png' }] as never
		for (const [withTicket, disabled] of [
			[true, false],
			[false, true],
		] as const) {
			const Wrapper = () => {
				const form = useForm({
					defaultValues: { ticket: withTicket ? ticket : null, attachments } as never,
				})
				return createElement(LauncherAttachmentChipsWiredReact, {
					control: form.control as never,
					uploadingFileNames: ['b.txt'],
					disabled,
				})
			}
			const react = renderToStaticMarkup(createElement('div', null, createElement(Wrapper)))
			const html = await draw((h) =>
				LauncherAttachmentChipsWired(h, {
					ticket: withTicket ? ticket : null,
					attachments,
					uploadingFileNames: ['b.txt'],
					disabled,
					onClearTicket: undefined as never,
					onChangeAttachments: () => undefined as never,
				}),
			)
			expect(normalizeHtml(html)).toBe(normalizeHtml(react))
		}
	})

	test('LauncherWorktreeTimingControl trigger matches the React trigger', async () => {
		for (const [value, blocked, disabled, repositoryCount] of [
			['now', false, false, 1],
			['later', false, true, 2],
			['never', true, false, 3],
		] as const) {
			const props = { value, repositoryCount, blocked, disabled }
			const react = parse(
				renderToStaticMarkup(
					createElement(LauncherWorktreeTimingControlReact, { ...props, onChange: noop, onBlur: noop }),
				),
			).querySelector('button')
			const { html } = await Effect.runPromise(HtmlServer.renderToHtml(LauncherWorktreeTimingControl, props))
			const port = parse(html).querySelector('button[data-slot="dropdown-menu-trigger"]')
			expect(react).not.toBeNull()
			expect(port).not.toBeNull()
			expect(normalize(withoutGeneratedIds(port) as Element)).toBe(
				normalize(withoutGeneratedIds(react) as Element),
			)
		}
	})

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

	test('LauncherWorkspaceDrawerWired matches the React markup while closed', async () => {
		for (const workspace of [
			workspaceOf(),
			workspaceOf({ projection: { kind: 'blocked', reason: { code: 'loading', message: 'Still loading.' } } }),
			workspaceOf({ projection: { kind: 'in-place', directory: '/work' } }),
			workspaceOf({ timing: 'later' }),
			workspaceOf({ readState: { status: 'loading' } }),
			workspaceOf({ readState: { status: 'error', file: 'workspace.json', message: 'Bad JSON.' } }),
			workspaceOf({
				readState: resolveWorkspaceReadState({ directory: '/work', repoContent: null, localContent: null }),
			}),
		]) {
			const Wrapper = () => {
				const form = useForm({
					defaultValues: { excludedRepositoryLocalPaths: [], defaultLaunchRepositoryLocalPath: '.' } as never,
				})
				return createElement(LauncherWorkspaceDrawerWiredReact, { control: form.control as never, workspace })
			}
			const react = renderToStaticMarkup(createElement(Wrapper))
			const { html } = await Effect.runPromise(
				HtmlServer.renderToHtml(LauncherWorkspaceDrawerWired, { workspace, defaultRepository: '.' }),
			)
			const reactRoot = parse(`<div>${react}</div>`).firstElementChild
			const portRoot = parse(`<div>${html}</div>`).firstElementChild
			for (const root of [reactRoot, portRoot]) {
				for (const element of root?.querySelectorAll('[id], [aria-controls]') ?? []) {
					withoutGeneratedIds(element)
				}
			}
			expect(normalize(portRoot as Element)).toBe(normalize(reactRoot as Element))
		}
	})
})
