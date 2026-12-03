import { HtmlLocator, HtmlPlay } from '@effect/ui/html/testing'
import { TestHost } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect, Exit, Stream } from 'effect'
import { beforeEach, expect, vi } from 'vitest'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { IssueSourceState, TicketProvider } from '@/minimalist/lib/tickets.ui'

import { AddButton } from './ComposerControls.ui'

const connect = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/useConnectIntegrationAction.ui', async () => {
	const { Effect } = await import('effect')
	return { connectIntegration: (provider: string) => Effect.sync(() => connect(provider)).pipe(Effect.as('started')) }
})

// Linear is connected, GitHub needs connecting, and this deployment has no Jira keys.
const STATES: Record<TicketProvider, IssueSourceState> = {
	linear: 'connected',
	github: 'disconnected',
	jira: 'not-set-up',
}
vi.mock('@/minimalist/lib/tickets.ui', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/minimalist/lib/tickets.ui')>()),
	issueSourceStateStream: (provider: TicketProvider) => Stream.concat(Stream.succeed(STATES[provider]), Stream.never),
}))

beforeEach(() => {
	connect.mockReset()
	useSettingsStore.setState({
		linearConfigured: true,
		linearEnabled: true,
		linearNeedsReauth: false,
		githubConfigured: true,
		jiraConfigured: false,
	})
})

it.layer(TestHost.layer())('the + menu issue items', (it) => {
	it.effect('says who can set up an integration this deployment lacks, and offers no connect', () =>
		Effect.gen(function* () {
			const play = yield* HtmlPlay.make(AddButton, { canAttach: true, disabled: false, canAddIssue: true })
			yield* play.click(HtmlLocator.role('button', { name: 'Add files or an issue' }))

			yield* play.expect(HtmlLocator.role('button', { name: /^Linear issue/, hidden: true })).toBeDisabled(false)
			yield* play
				.expect(HtmlLocator.role('button', { name: /^Connect GitHub/, hidden: true }))
				.toBeDisabled(false)
			yield* play.expect(HtmlLocator.role('button', { name: /Connect Jira/, hidden: true })).toBeAbsent()

			const jira = HtmlLocator.role('button', { name: /^Jira issue/, hidden: true })
			yield* play.expect(jira).toBeDisabled()
			yield* play.expect(jira).toHaveText(/Jira is not set up on this instance\. Check with your admin\./)
			// The menu is a modal dialog the test host never shows, hence `hidden: true`. A disabled control takes no
			// click, as in the browser.
			const click = yield* Effect.exit(play.click(jira))
			expect(Exit.isSuccess(click)).toBe(false)
			expect(connect).not.toHaveBeenCalled()
			expect(play.root.emitted).toEqual([])
		}),
	)
})
