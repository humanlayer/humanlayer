import { Html, HtmlServer } from '@effect/ui/html'
import type { StarterDowngradeEligibility } from '@humanlayer/ui/components/billing/types'
import { Effect, Schema } from 'effect'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { DowngradeToStarterAction as DowngradeToStarterActionReact } from './DowngradeToStarterAction'
import { DowngradeToStarterAction } from './DowngradeToStarterAction.ui'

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

const normalize = (html: string) => {
	const template = document.createElement('template')
	template.innerHTML = html
	for (const element of template.content.querySelectorAll('*')) {
		const attributes = [...element.attributes].sort((left, right) => left.name.localeCompare(right.name))
		attributes.forEach((attribute) => element.removeAttribute(attribute.name))
		attributes.forEach((attribute) => element.setAttribute(attribute.name, attribute.value))
	}
	return template.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
}

const eligibility = (overrides: Partial<StarterDowngradeEligibility>): StarterDowngradeEligibility => ({
	isEligible: true,
	activeMemberCount: 1,
	pendingInvitationCount: 0,
	usedCapacity: 1,
	freeCapacity: 4,
	disabledReason: null,
	...overrides,
})

const react = (input: StarterDowngradeEligibility, isPending: boolean) =>
	renderToStaticMarkup(
		createElement(
			'div',
			null,
			createElement(DowngradeToStarterActionReact, {
				eligibility: input,
				isPending,
				onDowngrade: () => undefined,
			}),
		),
	)

describe('DowngradeToStarterAction', () => {
	test.each([
		['eligible', eligibility({}), false],
		['pending', eligibility({}), true],
		['ineligible', eligibility({ isEligible: false }), false],
	] as const)('%s matches the React markup', async (_name, input, isPending) => {
		const html = await draw((h) =>
			h.div.children(
				DowngradeToStarterAction(h, { eligibility: input, isPending, onDowngrade: () => undefined as never }),
			),
		)
		expect(normalize(html)).toBe(normalize(react(input, isPending)))
	})

	test('with a reason the disabled button sits in a tooltip trigger and the reason is the popup', async () => {
		const input = eligibility({ isEligible: false, disabledReason: 'Remove 2 members first' })
		const html = await draw((h) =>
			h.div.children(
				DowngradeToStarterAction(h, {
					eligibility: input,
					isPending: false,
					onDowngrade: () => undefined as never,
				}),
			),
		)
		const reactDom = document.createElement('div')
		reactDom.innerHTML = react(input, false)
		const portDom = document.createElement('div')
		portDom.innerHTML = html
		const reactTrigger = reactDom.querySelector('[data-slot="tooltip-trigger"]')
		const portTrigger = portDom.querySelector('[data-slot="tooltip-trigger"]')
		expect(portTrigger?.tagName).toBe('SPAN')
		expect(portTrigger?.className).toBe(reactTrigger?.className)
		expect(portTrigger?.getAttribute('data-state')).toBe(reactTrigger?.getAttribute('data-state'))
		expect(normalize(portTrigger?.querySelector('button')?.outerHTML ?? '')).toBe(
			normalize(reactTrigger?.querySelector('button')?.outerHTML ?? ''),
		)
		expect(portDom.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe('Remove 2 members first')
	})
})
