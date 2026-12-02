import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import type { HostView } from '@/minimalist/lib/data.ui'

import {
	DirectoryMenu,
	DirectoryMenuEvents,
	DirectoryMenuMessage,
	GoToAddProject,
	HostMenu,
	HostMenuEvents,
	HostMenuMessage,
	TargetMenu,
	TargetMenuEvents,
	TargetMenuMessage,
} from './LaunchMenus.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

// SAFETY: a test: the menus read only these fields.
const host = { host: { host_id: 'vm' }, name: 'vm', online: true } as unknown as HostView

const props = { anchorId: 'anchor', open: true, host, target: null }

it('picks a project, and closes with it', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(TargetMenu, props)
			s.send(TargetMenuMessage.PickedProject({ projectId: 'project', name: 'HumanLayer' })).emitted(
				TargetMenuEvents.Picked({ target: { kind: 'project', projectId: 'project', name: 'HumanLayer' } }),
				TargetMenuEvents.RequestedClose(),
			)
		}),
	))

it('picks a recent directory, and closes with it', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(TargetMenu, props)
			s.send(TargetMenuMessage.PickedDirectory({ path: '/home/me/notes' })).emitted(
				TargetMenuEvents.Picked({ target: { kind: 'directory', path: '/home/me/notes' } }),
				TargetMenuEvents.RequestedClose(),
			)
		}),
	))

it('picks a typed path trimmed and keeps a half-typed one while the menu is closed', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(TargetMenu, props)
			s.send(TargetMenuMessage.UpdatedTypedPath({ value: '~/half' }))
			s.props({ ...props, open: false })
			s.props(props)
			expect(s.model.typedPath).toBe('~/half')
			s.send(TargetMenuMessage.UpdatedTypedPath({ value: ' ~/code/app ' }))
			s.send(TargetMenuMessage.SubmittedTypedPath()).emitted(
				TargetMenuEvents.Picked({ target: { kind: 'directory', path: '~/code/app' } }),
				TargetMenuEvents.RequestedClose(),
			)
			expect(s.model.typedPath).toBe('')
		}),
	))

it('ignores a blank typed path', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(TargetMenu, props)
			s.send(TargetMenuMessage.UpdatedTypedPath({ value: '   ' }))
			s.send(TargetMenuMessage.SubmittedTypedPath())
			expect(s.model.typedPath).toBe('   ')
		}),
	))

it('closes and opens the add-project page from the menu', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(TargetMenu, props)
			s.send(TargetMenuMessage.PickedAddProject())
				.emitted(TargetMenuEvents.RequestedClose())
				.expectExact(GoToAddProject)
			s.resolve(GoToAddProject, Component.noop)
		}),
	))

it('reads the directories only while the menu is open', () =>
	run(
		Effect.gen(function* () {
			const open = yield* Story.make(TargetMenu, props)
			expect(open.subscriptions.map((key) => key.split(':')[0])).toEqual(['projects', 'user', 'directories'])
			const closed = yield* Story.make(TargetMenu, { ...props, open: false })
			expect(closed.subscriptions).toEqual(['projects'])
		}),
	))

it('draws the directory part of the menu the React menu drew', async () => {
	const html = await Effect.runPromise(HtmlServer.renderToHtml(TargetMenu, props).pipe(Effect.map((r) => r.html)))
	expect(html).toContain('Directories on vm')
	expect(html).toContain('aria-label="Directory path"')
	expect(html).toContain('placeholder="Path on vm, e.g. ~/code/app"')
	expect(html).toContain('Add project…')
	const closed = await Effect.runPromise(
		HtmlServer.renderToHtml(TargetMenu, { ...props, open: false }).pipe(Effect.map((r) => r.html)),
	)
	expect(closed).not.toContain('Directories on')
})

it('picks a directory for a session on a host', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(DirectoryMenu, { anchorId: 'anchor', open: true, host, selected: null })
			s.send(DirectoryMenuMessage.PickedDirectory({ path: '/srv/app' })).emitted(
				DirectoryMenuEvents.Picked({ path: '/srv/app' }),
				DirectoryMenuEvents.RequestedClose(),
			)
		}),
	))

it('picks a host and closes with it', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(HostMenu, { anchorId: 'anchor', open: true, selectedId: null })
			expect(s.subscriptions).toEqual(['hosts'])
			s.send(HostMenuMessage.PickedHost({ hostId: 'vm' })).emitted(
				HostMenuEvents.Picked({ hostId: 'vm' }),
				HostMenuEvents.RequestedClose(),
			)
		}),
	))
