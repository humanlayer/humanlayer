import { Component } from '@effect/ui'
import { HtmlScene } from '@effect/ui/html/testing'
import { Locator, Story } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect } from 'vitest'
import { afterEach, beforeEach, it, vi } from 'vitest'

import { UpdateProvider } from '@/hooks/use-update.ui'

import { HandWindowAppearance } from './lib/color-scheme.ui'
import { UiProvider, UiStateMessage } from './lib/ui-state.ui'
import { MinimalistFrame, MinimalistFrameBody, MinimalistFrameBodyMessage } from './MinimalistFrame.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const updates = {
	update: null,
	isChecking: false,
	isDownloading: false,
	lastCheckedAtMs: null,
	urgency: 'normal' as const,
	changelogUrl: null,
	updateModalOpen: false,
}

beforeEach(() => {
	vi.stubGlobal('matchMedia', (query: string) => ({
		matches: false,
		media: query,
		addEventListener: () => {},
		removeEventListener: () => {},
	}))
})

afterEach(() => {
	vi.unstubAllGlobals()
})

const frame = HtmlScene.make(MinimalistFrame, {}, { slots: (h) => ({ children: h.p.children('The page') }) })

it('passes the page through to the frame', () =>
	run(
		Effect.gen(function* () {
			const s = (yield* frame).shared(UpdateProvider, updates)
			s.expect(Locator.text('The page')).toHaveText('The page')
		}),
	))

it('hands the stored preference to the window when the frame starts, and follows the system scheme', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(MinimalistFrameBody, {})
			expect(s.subscriptions.map((key) => key.split(':')[0])).toEqual(['system-dark'])
			expect(s.model.systemDark).toBe(false)
			s.expectExact(HandWindowAppearance)
			expect(s.pending[0]?.command.args).toEqual({ theme: 'system' })
			s.resolve(HandWindowAppearance, Component.noop)
			s.send(MinimalistFrameBodyMessage.ChangedSystemDark({ systemDark: true }))
			expect(s.model.systemDark).toBe(true)
		}),
	))

it('shows the toasts Sonner raised through the interface toast', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(MinimalistFrameBody, {})
			s.resolve(HandWindowAppearance, Component.noop)
			s.send(MinimalistFrameBodyMessage.RequestedToastSonner({ text: 'Saved' })).sent(
				UiProvider,
				UiStateMessage.ShowedToast({ text: 'Saved', action: undefined }),
			)
		}),
	))
