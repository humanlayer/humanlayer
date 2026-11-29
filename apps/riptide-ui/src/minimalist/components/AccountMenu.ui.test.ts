import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import {
	AccountMenu,
	AccountMenuEvents,
	AccountMenuMessage,
	GoToSettingsPage,
	SignOut,
	SwitchOrganization,
} from './AccountMenu.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const organizations = [
	{ organizationId: 'o1', organizationName: 'Acme' },
	{ organizationId: 'o2', organizationName: 'Beta' },
]

it('reads the signed-in user, the hosts and the organizations, and draws a closed menu with the account button', async () => {
	await run(
		Effect.gen(function* () {
			const s = yield* Story.make(AccountMenu, {})
			expect(s.subscriptions).toEqual(['auth', 'hosts', 'organizations'])
		}),
	)
	const html = await Effect.runPromise(HtmlServer.renderToHtml(AccountMenu, {}).pipe(Effect.map((r) => r.html)))
	expect(html).toContain('class="me"')
	expect(html).not.toContain('class="pop"')
	expect(html).not.toContain('host-chip')
})

it('opens on the account button and closes when the menu asks to', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(AccountMenu, {})
			s.send(AccountMenuMessage.ClickedAccount())
			expect(s.model.open).toBe(true)
			s.send(AccountMenuMessage.RequestedCloseMenu())
			expect(s.model.open).toBe(false)
		}),
	))

it('closes the menu and goes to the settings page it picked', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(AccountMenu, {})
			s.send(AccountMenuMessage.ClickedAccount())
			s.send(AccountMenuMessage.PickedSettingsPage({ to: '/settings/archived' })).expectExact(GoToSettingsPage)
			expect(s.model.open).toBe(false)
			s.resolve(GoToSettingsPage, Component.noop)
		}),
	))

it('closes on the current organization and switches to another, toasting a failed switch', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(AccountMenu, {})
			s.send(AccountMenuMessage.ChangedOrganizations({ organizations }))
			s.send(AccountMenuMessage.ChangedAuth({ user: null, organizationId: 'o1' }))
			s.send(AccountMenuMessage.ClickedAccount())
			s.send(AccountMenuMessage.PickedOrganization({ organizationId: 'o1', organizationName: 'Acme' }))
			expect(s.model.open).toBe(false)
			s.send(AccountMenuMessage.ClickedAccount())
			s.send(
				AccountMenuMessage.PickedOrganization({ organizationId: 'o2', organizationName: 'Beta' }),
			).expectExact(SwitchOrganization)
			expect(s.model.open).toBe(false)
			s.resolve(
				SwitchOrganization,
				AccountMenuMessage.FailedSwitchOrganization({ organizationName: 'Beta' }),
			).emitted(AccountMenuEvents.RequestedToast({ text: 'Could not switch to Beta. Try again.' }))
		}),
	))

it('signs out from the menu', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(AccountMenu, {})
			s.send(AccountMenuMessage.PickedSignOut()).expectExact(SignOut)
			s.resolve(SignOut, Component.noop)
		}),
	))
