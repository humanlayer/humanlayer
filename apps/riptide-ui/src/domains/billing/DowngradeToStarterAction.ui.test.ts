import { Html, HtmlServer } from '@effect/ui/html'
import type { StarterDowngradeEligibility } from '@humanlayer/ui/components/billing/types'
import { Effect, Schema } from 'effect'
import { describe, expect, test } from 'vitest'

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

const eligibility = (overrides: Partial<StarterDowngradeEligibility>): StarterDowngradeEligibility => ({
	isEligible: true,
	activeMemberCount: 1,
	pendingInvitationCount: 0,
	usedCapacity: 1,
	freeCapacity: 4,
	disabledReason: null,
	...overrides,
})

const render = (input: StarterDowngradeEligibility, isPending: boolean) =>
	draw((h) =>
		h.div.children(
			DowngradeToStarterAction(h, { eligibility: input, isPending, onDowngrade: () => undefined as never }),
		),
	).then((html) => {
		const dom = document.createElement('div')
		dom.innerHTML = html
		return dom
	})

describe('DowngradeToStarterAction', () => {
	test.each([
		['eligible', eligibility({}), false, 'Downgrade to Starter', false],
		['pending', eligibility({}), true, 'Downgrading...', true],
		['ineligible', eligibility({ isEligible: false }), false, 'Downgrade to Starter', true],
	] as const)('%s draws the button', async (_name, input, isPending, label, disabled) => {
		const dom = await render(input, isPending)
		const button = dom.querySelector('button')
		expect(button?.textContent).toBe(label)
		expect(button?.hasAttribute('disabled')).toBe(disabled)
		expect(dom.querySelector('[data-slot="tooltip-trigger"]')).toBeNull()
	})

	test('with a reason the disabled button sits in a tooltip trigger and the reason is the popup', async () => {
		const dom = await render(eligibility({ isEligible: false, disabledReason: 'Remove 2 members first' }), false)
		const trigger = dom.querySelector('[data-slot="tooltip-trigger"]')
		expect(trigger?.tagName).toBe('SPAN')
		expect(trigger?.className).toContain('cursor-not-allowed')
		expect(trigger?.querySelector('button')?.hasAttribute('disabled')).toBe(true)
		expect(dom.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe('Remove 2 members first')
	})
})
