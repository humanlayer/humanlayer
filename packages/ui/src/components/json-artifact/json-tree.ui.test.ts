import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { findJsonTreeMatches } from './json-artifact-search'
import { JsonTree, JsonTreeMessage } from './json-tree.ui'
import { buildJsonTreeModel } from './json-tree-model'

const built = buildJsonTreeModel({ service: 'riptide', ports: [3000, 5174], owner: null })
if (built.kind !== 'model') {
  throw new Error('expected a model')
}
const tree = built

const rowIdOf = (key: string | null) => {
  const row = tree.rows.find((candidate) => candidate.key === key)
  if (row === undefined) {
    throw new Error(`no row ${key}`)
  }
  return row.id
}

it('draws the tree with the roles, labels and classes of the React version', () =>
  Effect.runPromise(
    HtmlServer.renderToHtml(JsonTree, { model: tree }).pipe(
      Effect.map(({ html }) => {
        expect(html).toContain('role="tree"')
        expect(html).toContain('aria-label="JSON"')
        expect(html).toContain('role="treeitem"')
        expect(html).toContain('data-json-tree-label="service: &quot;riptide&quot;"')
        expect(html).toContain('aria-expanded="true"')
        expect(html).toContain('aria-level="2"')
        expect(html).not.toContain('role="list"')
        // The kit's tab stop on the scroll element is removed: only rows are focusable, as in React.
        expect(/<div[^>]*role="tree"[^>]*>/.exec(html)?.[0]).not.toContain('tabindex')
      }),
    ),
  ))

it('collapses a container with Enter and moves focus with the arrow keys', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* Story.make(JsonTree, { model: tree })
      const root = tree.rows[0]!.id
      const ports = rowIdOf('ports')
      s.send(JsonTreeMessage.PressedRowKey({ rowId: root, key: 'ArrowDown' }))
      expect(s.model.focusedId).toBe(tree.rows[1]!.id)
      expect(s.model.focusRowId).toBe(tree.rows[1]!.id)
      s.send(JsonTreeMessage.FocusedRow({ rowId: tree.rows[1]!.id }))
      expect(s.model.focusRowId).toBe('')
      // A collapsed container opens first, and the next ArrowRight steps into it.
      s.send(JsonTreeMessage.PressedRowKey({ rowId: ports, key: 'ArrowRight' }))
      expect(s.model.baseExpandedIds.has(ports)).toBe(true)
      s.send(JsonTreeMessage.PressedRowKey({ rowId: ports, key: 'ArrowRight' }))
      expect(s.model.focusedId).toBe(tree.rows.find((row) => row.parentId === ports)?.id)
      s.send(JsonTreeMessage.PressedRowKey({ rowId: ports, key: 'Enter' }))
      expect(s.model.baseExpandedIds.has(ports)).toBe(false)
      s.send(JsonTreeMessage.ClickedRow({ rowId: ports }))
      expect(s.model.baseExpandedIds.has(ports)).toBe(true)
    }).pipe(Effect.scoped),
  ))

it('opens the ancestors of a search match', () =>
  Effect.runPromise(
    HtmlServer.renderToHtml(JsonTree, {
      model: tree,
      matches: findJsonTreeMatches(tree, '5174'),
      activeMatchIndex: 0,
    }).pipe(
      Effect.map(({ html }) => {
        expect(html).toContain('data-json-search-active="true"')
      }),
    ),
  ))
