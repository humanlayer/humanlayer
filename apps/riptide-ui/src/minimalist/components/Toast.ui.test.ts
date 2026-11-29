import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it, vi } from 'vitest'

import { RunToastAction, Toast, ToastCard, ToastCardEvents, ToastCardMessage } from './Toast.ui'

const run = vi.fn()
const toast = { id: 7, text: 'Task unarchived', action: { label: 'Undo', run } }

it('closes from its dismiss button without running the action', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ToastCard, { toast })
			s.click(HtmlLocator.role('button', { name: 'Dismiss' })).emitted(
				ToastCardEvents.RequestedDismiss({ id: 7 }),
			)
			expect(run).not.toHaveBeenCalled()
		}).pipe(Effect.scoped),
	))

it('runs the action, then closes', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ToastCard, { toast })
			s.click(HtmlLocator.role('button', { name: 'Undo' }))
				.expectExact(RunToastAction)
				.resolve(RunToastAction, ToastCardMessage.CompletedRunToastAction())
				.emitted(ToastCardEvents.RequestedDismiss({ id: 7 }))
		}).pipe(Effect.scoped),
	))

it('waits for the full time only while nothing holds it', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ToastCard, { toast })
			expect(s.subscriptions).toEqual(['display-time:true'])
			s.send(ToastCardMessage.EnteredToast())
			expect(s.subscriptions).toEqual([])
			s.send(ToastCardMessage.LeftToast())
			expect(s.subscriptions).toEqual(['display-time:true'])
			s.send(ToastCardMessage.ElapsedDisplayTime()).emitted(ToastCardEvents.RequestedDismiss({ id: 7 }))
		}).pipe(Effect.scoped),
	))

it('keeps its live region with no toast', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(Toast, { toast: null })
			s.expect(HtmlLocator.role('status')).toHaveText('')
		}).pipe(Effect.scoped),
	))
