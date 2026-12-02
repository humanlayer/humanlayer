import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import type { Session } from '@humanlayer/db/tables/sessions'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import type { HostView } from '@/minimalist/lib/data.ui'

import {
	CopyPath,
	EnvironmentMenu,
	EnvironmentMenuEvents,
	EnvironmentMenuMessage,
	hostStatus,
	OpenInEditor,
} from './EnvironmentMenu.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

// SAFETY: a test: the menu reads only the columns given here.
const session = { id: 's1', task_id: null, working_directory: '/home/me/app' } as Session

const host = (online: boolean) =>
	// SAFETY: a test: the menu reads only these fields.
	({ name: 'vm', online, lastSeen: 0, host: { distribution: 'cli' } }) as unknown as HostView

const render = (value: HostView | null) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(EnvironmentMenu, { session, host: value }).pipe(Effect.map((r) => r.html)),
	)

it('draws the chip with the host, its state and the folder', async () => {
	const html = await render(host(true))
	expect(html).toContain('class="env-chip"')
	expect(html).toContain('aria-label="Environment: vm, online"')
	expect(html).toContain('title="/home/me/app"')
	expect(html).toContain('<span class="label mono">app</span>')
	expect(html).toContain('lucide-server')
})

it('marks an offline host, and claims neither state while hosts are loading', async () => {
	const offline = await render(host(false))
	expect(offline).toContain('class="env-chip offline"')
	expect(offline).toContain('title="vm is offline"')
	const loading = await render(null)
	expect(loading).toContain('aria-label="Environment: Host"')
	expect(loading).not.toContain('class="dot')
})

it('says how the host is doing', () => {
	expect(hostStatus(host(true), false)).toBe('Online')
	expect(hostStatus(null, true)).toBe('Checking…')
	expect(hostStatus(null, false)).toBe('This host is not connected to your account')
	expect(hostStatus(host(false), false)).toMatch(/^Offline, last seen /)
})

it('copies the path and says so', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(EnvironmentMenu, { session, host: host(true) })
			s.send(EnvironmentMenuMessage.ClickedChip())
			s.send(EnvironmentMenuMessage.PickedCopyPath()).expectExact(CopyPath)
			expect(s.model.open).toBe(false)
			s.resolve(CopyPath, EnvironmentMenuMessage.SucceededCopyPath()).emitted(
				EnvironmentMenuEvents.RequestedToast({ text: 'Path copied' }),
			)
		}),
	))

it('tells where to copy the path by hand when the clipboard refuses', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(EnvironmentMenu, { session, host: host(true) })
			s.send(EnvironmentMenuMessage.PickedCopyPath()).expectExact(CopyPath)
			s.resolve(CopyPath, EnvironmentMenuMessage.FailedCopyPath()).emitted(
				EnvironmentMenuEvents.RequestedToast({
					text: 'Could not copy the path. Select it in this menu and copy it by hand.',
				}),
			)
		}),
	))

it('opens the folder in the chosen editor, and names it in the failure', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(EnvironmentMenu, { session, host: host(true) })
			s.send(EnvironmentMenuMessage.ChangedEditor({ editor: 'cursor' }))
			s.send(EnvironmentMenuMessage.PickedOpenInEditor()).expectExact(OpenInEditor)
			s.resolve(OpenInEditor, Component.noop)
			s.send(EnvironmentMenuMessage.FailedOpenInEditor()).emitted(
				EnvironmentMenuEvents.RequestedToast({
					text: 'Could not open the folder in Cursor. Check that it is installed and the folder still exists.',
				}),
			)
		}),
	))
