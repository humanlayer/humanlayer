import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { PRODUCT_NAME } from './documentTitle'
import {
	DynamicDocumentTitle,
	DynamicDocumentTitleMessage as Message,
	documentTitleOf,
} from './DynamicDocumentTitle.ui'

type Model = Parameters<typeof documentTitleOf>[0]

const base: Model = {
	pathname: '/',
	sessionId: null,
	taskId: null,
	selectedArtifactId: null,
	isFullscreen: false,
	isFullscreenModalOpen: false,
	session: null,
	task: null,
	artifact: null,
}

const suffix = ` | ${PRODUCT_NAME}`

it('falls back to the product name away from a session or task', () => {
	expect(documentTitleOf(base)).toBe(import.meta.env.VITE_PUBLIC_DEVSTACK_ID || PRODUCT_NAME)
})

it('titles a session by its title, or by the start of its id while the row is missing or untitled', () => {
	const open = { ...base, pathname: '/sessions/abcdef123456', sessionId: 'abcdef123456' }
	expect(documentTitleOf(open)).toBe(`Session abcdef12${suffix}`)
	expect(documentTitleOf({ ...open, session: { id: 'abcdef123456', title: 'Fix the build' } })).toBe(
		`Fix the build${suffix}`,
	)
	expect(documentTitleOf({ ...open, session: { id: 'abcdef123456', title: '' } })).toBe(`Session abcdef12${suffix}`)
	// A row read for another session is not this session's.
	expect(documentTitleOf({ ...open, session: { id: 'other', title: 'Other' } })).toBe(`Session abcdef12${suffix}`)
})

it('titles a task by its name, and keeps the task over a session', () => {
	const open = { ...base, pathname: '/tasks/t1', taskId: 't1', sessionId: 's1', task: { id: 't1', name: 'Ship it' } }
	expect(documentTitleOf(open)).toBe(`Ship it${suffix}`)
})

it('names the artifact in fullscreen, on a session or task only', () => {
	const open = {
		...base,
		pathname: '/tasks/t1',
		taskId: 't1',
		task: { id: 't1', name: 'Ship it' },
		selectedArtifactId: 'a1',
		artifact: { id: 'a1', fileName: 'plan.md' },
	}
	expect(documentTitleOf(open)).toBe(`Ship it${suffix}`)
	expect(documentTitleOf({ ...open, isFullscreen: true })).toBe(`plan.md${suffix}`)
	expect(documentTitleOf({ ...open, isFullscreenModalOpen: true })).toBe(`plan.md${suffix}`)
	expect(documentTitleOf({ ...open, isFullscreen: true, pathname: '/settings', taskId: null })).toBe(
		import.meta.env.VITE_PUBLIC_DEVSTACK_ID || PRODUCT_NAME,
	)
})

it('reads the session and task rows only while their page is open', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const keys = (s: { subscriptions: ReadonlyArray<string> }) =>
				s.subscriptions.map((key) => key.split(':')[0])
			const s = yield* Story.make(DynamicDocumentTitle, {})
			expect(keys(s)).not.toContain('session')
			expect(keys(s)).not.toContain('task')
			s.send(Message.ChangedPathname({ pathname: '/sessions/s1' })).send(
				Message.ChangedSessionId({ sessionId: 's1' }),
			)
			expect(keys(s)).toContain('session')
			expect(keys(s)).not.toContain('task')
			s.send(Message.ChangedSelectedArtifactId({ artifactId: 'a1' }))
			expect(keys(s)).toContain('artifact')
		}).pipe(Effect.scoped),
	))
