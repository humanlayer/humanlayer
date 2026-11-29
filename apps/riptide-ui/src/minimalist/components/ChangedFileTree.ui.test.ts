import { HtmlServer } from '@effect/ui/html'
import { HtmlScene } from '@effect/ui/html/testing'
import type { TaskDiffFileRowType } from '@humanlayer/streams/diff'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { ChangedFileTree, ChangedFileTreeEvents, DrawChangedFileTree } from './ChangedFileTree.ui'

const file = (id: string, path: string, repoId = 'repo'): TaskDiffFileRowType => ({
	id,
	repoId,
	path,
	versionId: `${id}-version`,
	sessionId: 'session',
	additions: 1,
	deletions: 0,
	changeType: 'modified',
	binary: false,
})

const props = (files: ReadonlyArray<TaskDiffFileRowType>, selectedId?: string) => ({
	files,
	selectedId,
	isViewed: (row: TaskDiffFileRowType) => row.id === 'a',
	commentCount: (row: TaskDiffFileRowType) => (row.id === 'b' ? 2 : 0),
})

it('draws the tree of the files with their marks and the selection, and reports a picked file', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ChangedFileTree, props([file('a', 'src/a.ts'), file('b', 'src/b.ts')], 'b'))
			s.expectMount(
				DrawChangedFileTree({
					rows: [
						{ path: 'src/a.ts', fileId: 'a', changeType: 'modified', viewed: true, comments: 0 },
						{ path: 'src/b.ts', fileId: 'b', changeType: 'modified', viewed: false, comments: 2 },
					],
					selectedPath: 'src/b.ts',
					compact: false,
				}),
			)
				.mounted(DrawChangedFileTree, 'a')
				.emitted(ChangedFileTreeEvents.Picked({ fileId: 'a' }))
		}).pipe(Effect.scoped),
	))

it('names a file by its repository when the task spans several, and goes compact past forty rows', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const files = [file('a', 'x.ts', 'one'), file('b', 'x.ts', 'two')]
			const s = yield* HtmlScene.make(ChangedFileTree, props(files))
			s.expectMount(
				DrawChangedFileTree({
					rows: [
						{ path: 'one/x.ts', fileId: 'a', changeType: 'modified', viewed: true, comments: 0 },
						{ path: 'two/x.ts', fileId: 'b', changeType: 'modified', viewed: false, comments: 2 },
					],
					selectedPath: null,
					compact: false,
				}),
			).mounted(DrawChangedFileTree, 'b')
			s.emitted(ChangedFileTreeEvents.Picked({ fileId: 'b' }))
			const many = Array.from({ length: 41 }, (_, index) => file(`f${index}`, `dir/f${index}.ts`))
			const { html } = yield* HtmlServer.renderToHtml(ChangedFileTree, props(many))
			expect(html).toContain('--trees-item-height: 24px; --trees-density-override: 0.8')
			expect(html).toContain('aria-label="Changed files"')
		}).pipe(Effect.scoped),
	))
