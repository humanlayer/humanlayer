import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { BillingTabContent } from './BillingTabContent.ui'

const render = () =>
	Effect.runPromise(HtmlServer.renderToHtml(BillingTabContent, {}).pipe(Effect.map(({ html }) => html)))

it('draws nothing while billing is hidden', async () => {
	expect(await render()).not.toContain('Loading billing info')
})
