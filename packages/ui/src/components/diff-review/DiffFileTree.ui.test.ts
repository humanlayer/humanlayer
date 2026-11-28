import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Effect } from 'effect'
import { it } from 'vitest'

import {
  DiffFileTree,
  DiffFileTreeCommand,
  DiffFileTreeEvents,
  DrawFileTree,
  ReactiveDiffFileTree,
} from './DiffFileTree.ui'

const files = [
  { path: 'src/a.ts', status: 'modified' as const },
  { path: 'src/a.ts', status: 'added' as const },
  { path: 'src/b.ts', status: 'added' as const, openCommentCount: 2 },
]

it('shows the loading, unavailable and empty messages as a status', () =>
  Effect.runPromise(
  Effect.gen(function* () {
    const loading = yield* HtmlScene.make(DiffFileTree, { files, status: 'loading' })
    loading.expect(HtmlLocator.role('status')).toHaveText('Loading changed files...')
    const unavailable = yield* HtmlScene.make(DiffFileTree, { files, status: 'unavailable' })
    unavailable.expect(HtmlLocator.role('status')).toHaveText('Diffs are unavailable for this task workspace.')
    const empty = yield* HtmlScene.make(DiffFileTree, { files: [] })
    empty.expect(HtmlLocator.role('status')).toHaveText('No changed files.')
  }).pipe(Effect.scoped)),
)

it('shows an error as an alert', () =>
  Effect.runPromise(
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(DiffFileTree, { files, error: new Error('boom') })
    s.expect(HtmlLocator.role('alert')).toHaveText('Diffs could not be loaded.')
  }).pipe(Effect.scoped)),
)

const config = {
  files: [
    { path: 'src/a.ts', status: 'modified' as const },
    { path: 'src/b.ts', status: 'added' as const, openCommentCount: 2 },
  ],
  selectedPath: null,
  order: 'path' as const,
  style: {},
}

it('mounts the tree with no command and reports the rows it picks', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ReactiveDiffFileTree, { files: config.files })
      s.expectMount(DrawFileTree({ config, command: null }))
      s.mounted(DrawFileTree, { kind: 'selected', path: 'src/b.ts' })
      s.emitted(DiffFileTreeEvents.PickedFile({ path: 'src/b.ts' }))
      s.mounted(DrawFileTree, { kind: 'opened', path: 'src/a.ts' })
      s.emitted(DiffFileTreeEvents.PickedFile({ path: 'src/a.ts' }))
      s.emitted(DiffFileTreeEvents.OpenedFocusedFile({ path: 'src/a.ts' }))
    }).pipe(Effect.scoped),
  ))

it('passes the next command to the mount', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const command = DiffFileTreeCommand.make({ id: 1, action: 'focusNext' })
      const s = yield* HtmlScene.make(ReactiveDiffFileTree, { files: config.files, command })
      s.expectMount(DrawFileTree({ config, command }))
    }).pipe(Effect.scoped),
  ))
