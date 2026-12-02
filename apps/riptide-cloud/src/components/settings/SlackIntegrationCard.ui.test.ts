import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { SlackIntegrationCard } from './SlackIntegrationCard.ui'

const render = () =>
	Effect.runPromise(HtmlServer.renderToHtml(SlackIntegrationCard, {}).pipe(Effect.map(({ html }) => html)))

it('draws the disconnected card before the connection status loads', async () => {
	const html = await render()
	expect(html).toContain('Connect Slack to send task artifact updates to your workspace.')
	expect(html).toContain('Setup guide')
	expect(html).toContain('https://docs.humanlayer.com/guide/slack-integration')
	expect(html).toContain('Connect Slack')
	expect(html).toContain('Copy handoff URL')
	expect(html).not.toContain('Notification automations')
	expect(html).not.toContain('Disconnect?')
})
