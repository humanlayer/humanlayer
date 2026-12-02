import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { OptionalFeaturesSection } from './OptionalFeaturesSection.ui'

const render = () =>
	Effect.runPromise(HtmlServer.renderToHtml(OptionalFeaturesSection, {}).pipe(Effect.map(({ html }) => html)))

it('draws the four base features, disabled until the settings load, and hides the metrics switches', async () => {
	const html = await render()
	expect(html).toContain('Optional features')
	expect(html).toContain('Multiplayer prompting')
	expect(html).toContain('HumanLayer Library Researcher')
	expect(html).toContain('Public shareable links')
	expect(html).toContain('Access requests')
	expect(html).toContain("hiding the organization's existence from outsiders.")
	expect(html).not.toContain('Commit tracking')
	expect(html).toContain('disabled')
})
