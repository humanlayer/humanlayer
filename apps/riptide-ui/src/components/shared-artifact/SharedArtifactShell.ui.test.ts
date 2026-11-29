import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator, Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { SharedArtifactShell } from './SharedArtifactShell.ui'

it('shared artifact shell: follows the auth bridge through one subscription', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(SharedArtifactShell, { permission: 'comment' })
			expect(s.subscriptions.map((key) => key.split(':')[0])).toEqual(['auth'])
			expect(s.model.signedIn).toBe(false)
		}).pipe(Effect.scoped),
	))

const make = (props: { readonly title?: string; readonly permission?: 'view' | 'comment' }) =>
	HtmlScene.make(SharedArtifactShell, props, {
		slots: (h) => ({ action: h.span.children('Extra action'), content: h.p.children('Body') }),
	})

it('shared artifact shell: draws the title, the permission badge, the action, the body and the sign-in button for a guest', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* make({ permission: 'comment' })
			s.expect(Locator.text('Shared artifact'))
				.toHaveText('Shared artifact')
				.expect(Locator.text('Can comment'))
				.toHaveText('Can comment')
				.expect(Locator.text('Extra action'))
				.toHaveText('Extra action')
				.expect(Locator.text('Body'))
				.toHaveText('Body')
				.expect(HtmlLocator.role('button', { name: 'Sign in' }))
				.toHaveText('Sign in')
				.expect(Locator.text('Open HumanLayer'))
				.toBeAbsent()
			const plain = yield* make({ title: 'plan.md' })
			plain.expect(Locator.text('plan.md')).toHaveText('plan.md').expect(Locator.text('View only')).toBeAbsent()
		}).pipe(Effect.scoped),
	))
