import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import type { LauncherV3DraftPersistence } from '@/modules/launcher-v3/launcher-v3-drafts'

import { LauncherSuggestionChips } from './chips/LauncherSuggestionChips.ui'
import { LauncherAutoAdvanceControl } from './controls/LauncherAutoAdvanceControlWired.ui'
import { LauncherWorkflowControl } from './controls/LauncherWorkflowControlWired.ui'
import { LauncherRecentDrafts } from './drafts/LauncherRecentDrafts.ui'
import { createLauncherV3DraftController } from './drafts/useLauncherV3DraftController.ui'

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
const normalize = (root: ParentNode) => {
	const copy = document.createElement('div')
	copy.innerHTML =
		root instanceof Element
			? root.outerHTML
			: (root as DocumentFragment & { firstElementChild: Element }).firstElementChild.outerHTML
	for (const element of copy.querySelectorAll('*')) {
		const attributes = [...element.attributes].sort((left, right) => left.name.localeCompare(right.name))
		attributes.forEach((attribute) => element.removeAttribute(attribute.name))
		attributes.forEach((attribute) => element.setAttribute(attribute.name, attribute.value.replace(/;$/, '')))
	}
	return copy.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
}

const normalizeHtml = (html: string) => normalize(parse(`<div>${html}</div>`))

const noop = () => {}

describe('launcher-v3 ports', () => {
	test('LauncherSuggestionChips draws nothing without chips', async () => {
		const html = await draw((h) =>
			LauncherSuggestionChips(h, {
				chips: [],
				onSelectChip: () => undefined as never,
				onDismissChip: () => undefined as never,
			}),
		)
		expect(normalizeHtml(html)).toBe('<div><div></div></div>')
	})

	test('LauncherRecentDrafts draws nothing when hidden or empty', async () => {
		const input = {
			onRestore: () => undefined as never,
			onArchive: () => undefined as never,
			onViewAll: () => undefined as never,
		}
		const hidden = await draw((h) =>
			LauncherRecentDrafts(h, { drafts: [{ id: 'a', text: 'x', timeLabel: '' }], visible: false, ...input }),
		)
		const empty = await draw((h) => LauncherRecentDrafts(h, { drafts: [], visible: true, ...input }))
		expect(normalizeHtml(hidden)).toBe('<div><div></div></div>')
		expect(normalizeHtml(empty)).toBe('<div><div></div></div>')
	})

	test('createLauncherV3DraftController builds the lifecycle the hook did', () => {
		const writes: string[] = []
		const persistence = {
			readLaunchIdentity: (id: string) => ({
				draftId: id,
				firstSessionId: 's',
				firstEventId: 'e',
				state: 'editing' as const,
			}),
			writeLaunchIdentity: (identity: { draftId: string }) => writes.push(identity.draftId),
			removeLaunchIdentity: () => {},
			removeRecovery: () => {},
			removeExtras: () => {},
		} as unknown as LauncherV3DraftPersistence
		const controller = createLauncherV3DraftController({ initialDraftId: 'draft-1', persistence })
		expect(controller.persistence).toBe(persistence)
		expect(controller.lifecycle.activeId()).toBe('draft-1')
		expect(controller.lifecycle.ensureLaunchIdentity().firstSessionId).toBe('s')
		expect(controller.lifecycle.hasUploadBoundIdentity()).toBe(false)
		expect(createLauncherV3DraftController({ persistence }).lifecycle.activeId()).toBeUndefined()
	})

	test('LauncherAutoAdvanceControl tooltip text follows the workflow', async () => {
		const textOf = async (
			autoAdvance: boolean,
			workflowType: 'outline_only' | 'prd_tdd' | 'freeform' | 'oneshot',
		) => {
			const { html } = await Effect.runPromise(
				HtmlServer.renderToHtml(LauncherAutoAdvanceControl, { autoAdvance, workflowType }),
			)
			return parse(html).querySelector('[data-slot="tooltip-content"] p')?.textContent
		}
		expect(await textOf(true, 'outline_only')).toBe('Auto advance to design when finished')
		expect(await textOf(false, 'prd_tdd')).toBe('Do not auto advance to PRD when finished')
		expect(await textOf(false, 'oneshot')).toBe('Do not auto advance to pull request when finished')
		expect(await textOf(true, 'freeform')).toBe('automatically create a PR once implementation is finished')
	})

	test('LauncherWorkflowControl lists the options of its presentation', async () => {
		const labelsOf = async (presentation: 'named' | 'task-size') => {
			const { html } = await Effect.runPromise(
				HtmlServer.renderToHtml(LauncherWorkflowControl, {
					workflowType: 'outline_only',
					autoAdvance: true,
					presentation,
				}),
			)
			const root = parse(html)
			return {
				heading: root.querySelector('[data-slot="dropdown-menu-label"]')?.textContent,
				items: [...root.querySelectorAll('[data-slot="dropdown-menu-radio-item"]')].map(
					(item) => item.firstElementChild?.nextElementSibling?.firstElementChild?.textContent,
				),
				checked: [...root.querySelectorAll('[data-slot="dropdown-menu-radio-item"][data-state="checked"]')]
					.length,
			}
		}
		expect(await labelsOf('named')).toEqual({
			heading: 'How should HumanLayer run this task?',
			items: ['RPI', 'PRD / TDD', 'Freeform'],
			checked: 1,
		})
		expect(await labelsOf('task-size')).toEqual({
			heading: 'How big is this task?',
			items: ['Small', 'Medium', 'Large', 'Exploratory'],
			checked: 1,
		})
	})
})
