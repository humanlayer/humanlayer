import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, type Scope } from 'effect'
import { beforeAll, expect, it } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import { SettingsBreadcrumb } from './SettingsBreadcrumb.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

beforeAll(() => {
	// SAFETY: the view only asks the router for the href of a link.
	const router = {
		buildLocation: (options: { to: string }) => ({ href: options.to }),
		history: { createHref: (href: string) => href },
	} as never
	stageBridge(RouterBridge, router)
})

it('links the settings page and names the open section', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(SettingsBreadcrumb, { pathname: '/settings/projects' })
			s.expect(HtmlLocator.role('link', { name: 'HumanLayer' }))
				.toExist()
				.expect(HtmlLocator.role('link', { name: 'Settings' }))
				.toExist()
		}),
	))

it('shows the project being created as New, with its section linking back', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(SettingsBreadcrumb, { pathname: '/settings/projects/new' })
			s.expect(HtmlLocator.role('link', { name: 'Projects' }))
				.toHaveAttribute('href', '/settings/projects')
				.expect(HtmlLocator.role('link', { name: 'New' }))
				.toExist()
		}),
	))

it('draws Settings as the current page at the settings root', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(SettingsBreadcrumb, { pathname: '/settings' })
			s.expect(HtmlLocator.role('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
		}),
	))
