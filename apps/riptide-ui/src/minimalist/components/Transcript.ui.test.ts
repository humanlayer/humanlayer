import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect, it, vi } from 'vitest'

import type { FileEdits } from '@/minimalist/lib/tools'
import type { Turn } from '@/minimalist/lib/transcript'

import { AgentTurn } from './Transcript.ui'

const { turnWrites } = vi.hoisted(() => ({ turnWrites: vi.fn() }))

vi.mock('@/minimalist/lib/tools', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/minimalist/lib/tools')>()),
	turnWrites,
}))

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const turn: Extract<Turn, { kind: 'agent' }> = {
	kind: 'agent',
	id: 'turn',
	steps: [],
	answer: null,
	startedAt: 1000,
	endedAt: 2000,
}

const draw = (files: FileEdits[]) => {
	turnWrites.mockReturnValue({ docs: [], files })
	return HtmlScene.make(AgentTurn, { turn, live: false, reviewable: false, canOpen: false })
}

it.each([1, 2])('hides the card when all %i files have zero line counts', (count) =>
	run(
		Effect.gen(function* () {
			const s = yield* draw(
				Array.from({ length: count }, (_, index) => ({ path: `file-${index}.ts`, added: 0, removed: 0 })),
			)
			s.expect(Locator.attr('class', 'diffcard edits')).toBeAbsent()
		}),
	),
)

it.each([
	{ added: 3, removed: 0 },
	{ added: 0, removed: 2 },
	{ added: 3, removed: 2 },
])('shows the card for +$added/-$removed', ({ added, removed }) =>
	run(
		Effect.gen(function* () {
			const s = yield* draw([{ path: 'src/file.ts', added, removed }])
			s.expect(Locator.text('Edited file.ts')).toExist()
			s.expect(Locator.text(`+${added}`)).toExist()
			s.expect(Locator.text(`−${removed}`)).toExist()
		}),
	),
)

it('opens the Review tab on the file when the task can review', () =>
	run(
		Effect.gen(function* () {
			turnWrites.mockReturnValue({ docs: [], files: [{ path: 'src/file.ts', added: 1, removed: 0 }] })
			const s = yield* HtmlScene.make(AgentTurn, { turn, live: false, reviewable: true, canOpen: true })
			s.expect(HtmlLocator.role('button', { name: 'Review' })).toExist()
			expect(turnWrites).toHaveBeenCalled()
		}),
	))
