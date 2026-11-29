import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { MobileBreadcrumb as MobileBreadcrumbReact } from './MobileBreadcrumb'
import { MobileBreadcrumb, type MobileBreadcrumbProps } from './MobileBreadcrumb.ui'

const details = [
	{ label: 'Host', value: 'dex-macbook (a1b2c3)' },
	{ label: 'Directory', value: '/Users/dex/workspaces/syncopate', mono: true },
]

// Compare the DOM, not the serialisation: attribute order means nothing, and generated ids differ.
const normalize = (html: string) => {
	const template = document.createElement('template')
	template.innerHTML = html
	for (const element of template.content.querySelectorAll('*')) {
		const attributes = [...element.attributes].sort((left, right) => left.name.localeCompare(right.name))
		attributes.forEach((attribute) => element.removeAttribute(attribute.name))
		attributes.forEach((attribute) =>
			element.setAttribute(
				attribute.name,
				attribute.name === 'id' || attribute.name === 'aria-controls' ? 'details-id' : attribute.value,
			),
		)
	}
	return template.innerHTML.replace(/<!--[\s\S]*?-->/g, '')
}

const draw = (props: typeof MobileBreadcrumbProps.Type) =>
	Effect.runPromise(HtmlServer.renderToHtml(MobileBreadcrumb, props)).then(({ html }) => html)

describe('MobileBreadcrumb', () => {
	test('matches the React markup with a back button, details and an offline host', async () => {
		const html = await draw({ title: 'Fix auth bug', isHostOffline: true, details, showBackButton: true })
		const react = renderToStaticMarkup(
			createElement(MobileBreadcrumbReact, {
				title: 'Fix auth bug',
				isHostOffline: true,
				details,
				showBackButton: true,
				onBack: () => undefined,
			}),
		)
		expect(normalize(html)).toBe(normalize(react))
	})

	test('matches the React markup for a plain title', async () => {
		const html = await draw({ title: 'New Task' })
		const react = renderToStaticMarkup(createElement(MobileBreadcrumbReact, { title: 'New Task' }))
		expect(normalize(html)).toBe(normalize(react))
	})
})
