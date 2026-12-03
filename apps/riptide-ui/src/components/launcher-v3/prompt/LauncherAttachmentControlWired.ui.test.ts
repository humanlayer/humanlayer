import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { deriveTicketAutoFetch } from '@/hooks/useTicketAutoFetch'

import { LauncherAttachmentControl } from './LauncherAttachmentControl.ui'
import {
	ConnectProviderIntegration,
	settingsIntegrationState,
	EnsureRememberedRepositoryKey,
	LauncherAttachmentControlWired,
	LauncherAttachmentControlWiredEvents,
	LauncherAttachmentControlWiredMessage,
} from './LauncherAttachmentControlWired.ui'

const integration = { status: 'available', description: 'Import from an issue' } as const

// The control mounts as a root, and a root cannot place a slot: the dialog slot is only for the wired control.
test('the control draws as a root without a dialog slot', async () => {
	const { html } = await Effect.runPromise(
		HtmlServer.renderToHtml(LauncherAttachmentControl, {
			ticket: null,
			integrations: { linear: integration, github: integration, jira: integration },
			providerShortcuts: { linear: 'L', github: 'G', jira: 'J' },
		}),
	)
	expect(html).toContain('aria-label="Attachments"')
})

const reset = () =>
	useSettingsStore.setState({
		linearEnabled: false,
		linearNeedsReauth: false,
		jiraEnabled: false,
		jiraNeedsReauth: false,
		jiraConfigured: true,
		linearConfigured: true,
		githubConfigured: true,
	})
beforeEach(reset)
afterEach(reset)

const props = { ticket: null } as const
const start = () =>
	Effect.gen(function* () {
		const s = yield* Story.make(LauncherAttachmentControlWired, props)
		// What `useLocalStorage` did on mount.
		return s.resolve(EnsureRememberedRepositoryKey, Component.noop)
	})

it.effect('opens the ticket dialog for a connected provider', () =>
	Effect.gen(function* () {
		useSettingsStore.setState({ linearEnabled: true })
		const s = yield* start()
		s.send(LauncherAttachmentControlWiredMessage.RequestedProvider({ provider: 'linear' }))
		expect(s.model.activeProvider).toBe('linear')
		expect(s.model.input).toBe('')
		s.send(LauncherAttachmentControlWiredMessage.RequestedCloseTicketDialog())
		expect(s.model.activeProvider).toBeNull()
	}),
)

it.effect('connects an unavailable provider, and opens the dialog when it was already connected', () =>
	Effect.gen(function* () {
		const s = yield* start()
		s.send(LauncherAttachmentControlWiredMessage.RequestedProvider({ provider: 'jira' })).expectExact(
			ConnectProviderIntegration,
		)
		s.resolve(
			ConnectProviderIntegration,
			LauncherAttachmentControlWiredMessage.CompletedConnectIntegration({ provider: 'jira', outcome: 'started' }),
		)
		expect(s.model.activeProvider).toBeNull()
		s.send(LauncherAttachmentControlWiredMessage.RequestedProvider({ provider: 'jira' })).expectExact(
			ConnectProviderIntegration,
		)
		s.resolve(
			ConnectProviderIntegration,
			LauncherAttachmentControlWiredMessage.CompletedConnectIntegration({
				provider: 'jira',
				outcome: 'already-connected',
			}),
		)
		expect(s.model.activeProvider).toBe('jira')
	}),
)

it.effect('attaches the resolved Linear ticket and closes the dialog', () =>
	Effect.gen(function* () {
		useSettingsStore.setState({ linearEnabled: true })
		const s = yield* start()
		s.send(LauncherAttachmentControlWiredMessage.RequestedProvider({ provider: 'linear' }))
		s.send(LauncherAttachmentControlWiredMessage.UpdatedTicketDialogInput({ value: 'eng-12' }))
		s.send(LauncherAttachmentControlWiredMessage.DebouncedInput({ value: 'eng-12' }))
		// Nothing resolved yet: attaching does nothing.
		s.send(LauncherAttachmentControlWiredMessage.RequestedAttachTicketDialog())
		expect(s.model.activeProvider).toBe('linear')
		s.send(
			LauncherAttachmentControlWiredMessage.ChangedTicketFetch({
				fetch: deriveTicketAutoFetch({
					watchedMode: 'linear',
					trimmedJiraId: '',
					linearMetadata: {
						data: {
							identifier: 'ENG-12',
							title: 'Fix stalls',
							branch: 'me/eng-12-fix-stalls',
							url: 'https://linear.app/x',
						},
						error: null,
						isFetching: false,
					},
					jiraIssue: { data: undefined, error: null, isFetching: false },
				}),
			}),
		)
		s.send(LauncherAttachmentControlWiredMessage.RequestedAttachTicketDialog())
		s.emitted(
			LauncherAttachmentControlWiredEvents.AttachedTicket({
				ticket: {
					provider: 'linear',
					ticketId: 'ENG-12',
					name: '[ENG-12] Fix stalls',
					slug: 'eng-12-fix-stalls',
					url: 'https://linear.app/x',
					githubRepository: null,
				},
			}),
		)
		expect(s.model.activeProvider).toBeNull()
		expect(s.model.input).toBe('')
	}),
)

it.effect('listens for the three provider hotkeys', () =>
	Effect.gen(function* () {
		const s = yield* start()
		expect(s.subscriptions.filter((key) => key.includes('-hotkey'))).toHaveLength(3)
	}),
)

test('an integration this deployment has no keys for says who can set it up', () => {
	expect(settingsIntegrationState({ provider: 'Jira', configured: false, enabled: true, needsReauth: true })).toEqual(
		{
			status: 'unsupported',
			description: 'Jira is not set up on this instance. Check with your admin.',
		},
	)
})

it.effect('a provider this deployment has no keys for neither connects nor opens the dialog', () =>
	Effect.gen(function* () {
		useSettingsStore.setState({ jiraConfigured: false })
		const s = yield* start()
		s.send(LauncherAttachmentControlWiredMessage.RequestedProvider({ provider: 'jira' }))
		expect(s.model.activeProvider).toBeNull()
		expect(s.pending).toHaveLength(0)
	}),
)
