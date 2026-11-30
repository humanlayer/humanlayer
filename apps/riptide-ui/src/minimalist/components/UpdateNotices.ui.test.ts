import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { it } from 'vitest'

import { UpdateProvider, UpdateProviderMessage } from '@/hooks/use-update.ui'

import { UpdateLine } from './UpdateNotices.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const shared = (hasUpdate: boolean) => ({
	update: hasUpdate
		? {
				version: '9.9.9',
				body: '',
				currentVersion: '1.0.0',
				urgency: 'normal' as const,
				rawJson: {},
				changelogUrl: null,
			}
		: null,
	isChecking: false,
	isDownloading: false,
	lastCheckedAtMs: null,
	urgency: 'normal' as const,
	changelogUrl: null,
	updateModalOpen: false,
})

const updateLine = HtmlLocator.role('button', { name: /Update to/ })

it('draws the line while an update waits and opens the update dialog from it', () =>
	run(
		Effect.gen(function* () {
			const s = (yield* HtmlScene.make(UpdateLine, {})).shared(UpdateProvider, shared(true))
			s.expect(Locator.text('Update to 9.9.9')).toExist()
			s.click(updateLine)
			s.sent(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: true }))
		}),
	))

it('draws nothing without an update', () =>
	run(
		Effect.gen(function* () {
			const s = (yield* HtmlScene.make(UpdateLine, {})).shared(UpdateProvider, shared(false))
			s.expect(updateLine).toBeAbsent()
		}),
	))
