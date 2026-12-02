import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import type { FileMatch } from '@/integrations/desktop/filesystem'

import {
	FileMentionDropdown,
	FileMentionDropdownEvents as Events,
	FileMentionDropdownMessage as Message,
} from './FileMentionDropdown.ui'

const handle = { current: null }

const artifact = (id: string, fileName: string): TaskArtifact => ({
	id,
	file_name: fileName,
	task_id: 't1',
	task_slug: 'fix-build',
	last_updated_at: null,
	resource_owner_user_id: null,
	share_key: null,
	share_enabled: null,
})

const file = (path: string, isDirectory: boolean): FileMatch => ({
	path,
	display_path: path,
	is_directory: isDirectory,
	score: 1,
	matched_indexes: [],
})

// SAFETY: a test result: the port reads only status, data and isFetching.
const searched = (data: FileMatch[]) => ({ status: 'success', data, isFetching: false }) as never

it('picks the artifact that was clicked, as a path under the task', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(FileMentionDropdown, { query: '', taskId: 't1', keyHandle: handle })
			s.send(Message.ChangedArtifacts({ artifacts: [artifact('a1', 'plan.md'), artifact('a2', 'notes.md')] }))
				.send(Message.RequestedPick({ index: 1 }))
				.emitted(
					Events.Picked({
						id: '@.humanlayer/tasks/fix-build/notes.md',
						label: 'notes.md',
						isDirectory: false,
						isArtifact: true,
					}),
				)
		}).pipe(Effect.scoped),
	))

it('reads the selected index as 0 once the query changed, and clamps it to the results', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(FileMentionDropdown, { query: 'pl', taskId: 't1', keyHandle: handle })
			s.send(Message.ChangedArtifacts({ artifacts: [artifact('a1', 'plan.md'), artifact('a2', 'notes.md')] }))
				.send(Message.MovedSelection({ index: 5 }))
				.send(Message.RequestedPick({ index: 5 }))
				.expectNone()
			expect(s.model.nav).toEqual({ query: 'pl', index: 5 })
		}).pipe(Effect.scoped),
	))

it('descends into a directory of a typed path, and mentions a file', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(FileMentionDropdown, {
				query: '/tmp/x',
				taskId: null,
				canContinueQuery: true,
				keyHandle: handle,
			})
			s.send(
				Message.ChangedFileSearch({
					result: searched([file('/tmp/x/dir', true), file('/tmp/x/a.txt', false)]),
				}),
			)
				.send(Message.RequestedPick({ index: 0 }))
				.emitted(Events.RequestedContinueQuery({ text: '/tmp/x/dir/' }))
				.send(Message.RequestedPick({ index: 1 }))
				.emitted(
					Events.Picked({
						id: '@/tmp/x/a.txt',
						label: '/tmp/x/a.txt',
						isDirectory: false,
						isArtifact: false,
					}),
				)
		}).pipe(Effect.scoped),
	))

it('keeps the last results while the next search is pending', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(FileMentionDropdown, { query: '/tmp/x', taskId: null, keyHandle: handle })
			s.send(Message.ChangedFileSearch({ result: searched([file('/tmp/x/a.txt', false)]) }))
				// SAFETY: a test result: a search that has not answered.
				.send(
					Message.ChangedFileSearch({
						result: { status: 'pending', data: undefined, isFetching: true } as never,
					}),
				)
			expect(s.model.fileMatches.map((match) => match.path)).toEqual(['/tmp/x/a.txt'])
			expect(s.model.isFetching).toBe(true)
		}).pipe(Effect.scoped),
	))
