import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { toast } from 'sonner'
import { expect, it, vi } from 'vitest'

import {
	SonnerToastBridge,
	SonnerToastBridgeEvents,
	SonnerToastBridgeMessage,
	takeSonnerToasts,
} from './SonnerToastBridge.ui'

it('takes each Sonner toast once and clears it from Sonner', () => {
	const onClick = vi.fn()
	toast('Saved', { description: 'All good' })
	toast.error('Could not save', { action: { label: 'Retry', onClick } })
	const taken = takeSonnerToasts()
	expect(taken.map(({ text }) => text)).toEqual(['Saved. All good', 'Could not save'])
	taken[1]?.action?.run()
	expect(taken[1]?.action?.label).toBe('Retry')
	expect(onClick).toHaveBeenCalledOnce()
	expect(takeSonnerToasts()).toEqual([])
})

it('listens for toasts while mounted and asks its parent to show each one', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(SonnerToastBridge, {})
			expect(s.subscriptions).toEqual(['sonner-toasts'])
			s.send(SonnerToastBridgeMessage.ReceivedSonnerToast({ text: 'Saved' })).emitted(
				SonnerToastBridgeEvents.RequestedToast({ text: 'Saved', action: undefined }),
			)
		}).pipe(Effect.scoped),
	))
