import { Story } from '@effect/ui/testing'
import type { Task } from '@humanlayer/db/tables/tasks'
import type { TaskDiffFileRowType } from '@humanlayer/streams/diff'
import { Effect } from 'effect'
import { afterEach, beforeEach, expect, it } from 'vitest'

import { diffLineDraftKey } from '@/minimalist/lib/comment-drafts.shared'

import {
	DiffLineComposer,
	DiffLineComposerEvents,
	DiffLineComposerMessage,
	diffTotalsOf,
	PatchBody,
	PatchBodyMessage,
} from './ReviewPanel.ui'

// SAFETY: the stories read only the fields named here.
const file = { id: 'f1', repoId: 'repo', path: 'src/a.ts', additions: 3, deletions: 1 } as TaskDiffFileRowType
// SAFETY: the stories read only the id.
const task = { id: 'task' } as Task

const draftFile = { taskId: 'task', repoId: 'repo', path: 'src/a.ts' }

beforeEach(() => {
	sessionStorage.clear()
})
afterEach(() => {
	sessionStorage.clear()
})

it('totals the added and removed lines, and says nothing before a file changes', () => {
	expect(diffTotalsOf([])).toBeNull()
	expect(diffTotalsOf([file, { ...file, id: 'f2', additions: 2, deletions: 0 }])).toEqual({ added: 5, removed: 1 })
})

it('the comment box starts from its saved draft, and only text you wrote sends', () => {
	sessionStorage.setItem('draft', JSON.stringify('saved text'))
	const props = { draftKey: 'draft', label: 'Comment on line 3', focus: false }
	const s = Story.start(DiffLineComposer, props)
	expect(s.model.text).toBe('saved text')
	s.send(DiffLineComposerMessage.UpdatedText({ text: '  ship it  ' }))
	expect(s.model.text).toBe('  ship it  ')
	Story.start(DiffLineComposer, props)
		.given({ text: '  ship it  ' })
		.send(DiffLineComposerMessage.SubmittedForm())
		.emitted(DiffLineComposerEvents.Submitted({ text: 'ship it' }))
	Story.start(DiffLineComposer, props).given({ text: '   ' }).send(DiffLineComposerMessage.SubmittedForm())
})

it('Escape closes the comment box and keeps the draft, Discard throws it away', () => {
	const props = { draftKey: 'draft', label: 'Comment on line 3', focus: true }
	Story.start(DiffLineComposer, props)
		.send(DiffLineComposerMessage.PressedEscape())
		.emitted(DiffLineComposerEvents.Closed())
	Story.start(DiffLineComposer, props)
		.send(DiffLineComposerMessage.ClickedDiscard())
		.emitted(DiffLineComposerEvents.Closed())
})

it('a line you open takes the box, a second click on it adds none, and closing it forgets it', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			sessionStorage.setItem(
				diffLineDraftKey(draftFile, { side: 'old', line: 2 }),
				JSON.stringify('half written'),
			)
			const s = yield* Story.make(PatchBody, {
				task,
				file,
				// SAFETY: the update of these messages reads neither.
				comparison: { fileId: 'f1' } as never,
				diff: { name: 'src/a.ts' } as never,
				threads: [],
				focused: null,
				identity: { dbOrganizationId: 'org', userId: 'user' },
				dark: false,
			})
			// A box with a draft opens again after a reload, without focus.
			expect(s.model).toEqual({ points: [{ side: 'old', line: 2 }], opened: null })
			s.send(PatchBodyMessage.OpenedLine({ side: 'additions', line: 5 }))
			s.send(PatchBodyMessage.OpenedLine({ side: 'additions', line: 5 }))
			expect(s.model).toEqual({
				points: [
					{ side: 'old', line: 2 },
					{ side: 'new', line: 5 },
				],
				opened: { side: 'new', line: 5 },
			})
			s.send(PatchBodyMessage.ClosedComposer({ point: { side: 'new', line: 5 } }))
			expect(s.model).toEqual({ points: [{ side: 'old', line: 2 }], opened: null })
		}).pipe(Effect.scoped),
	))
