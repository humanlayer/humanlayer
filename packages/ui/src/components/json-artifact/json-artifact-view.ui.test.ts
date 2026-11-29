import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { JsonArtifactViewPairDemo } from '../__ports__/json-artifact-view.pair.ui'
import { countJsonArtifactMatches, createJsonArtifactSearchHandle } from './json-artifact-view.ui'

const CONTENT = JSON.stringify({ service: 'riptide', ports: [3000, 5174] })

const render = (props: { readonly content: string }) =>
  Effect.runPromise(HtmlServer.renderToHtml(JsonArtifactViewPairDemo, props).pipe(Effect.map(({ html }) => html)))

it('draws the tree for a JSON value and the raw source with a status line for a fallback', async () => {
  expect(await render({ content: CONTENT })).toContain('role="tree"')
  const fallback = await render({ content: '{ "status": ready }' })
  expect(fallback).toContain('role="status"')
  expect(fallback).toContain('<pre class="p-4 bg-terminal-bg')
  expect(fallback).not.toContain('role="tree"')
})

it('counts matches as the React handle reported them', () => {
  expect(countJsonArtifactMatches(CONTENT, 'json', 'riptide')).toBe(1)
  expect(countJsonArtifactMatches(CONTENT, 'json', '')).toBe(0)
  expect(countJsonArtifactMatches('not json', 'json', 'x')).toBe(0)
})

it('hands the caller the query and active index its handle was driven with', () => {
  const seen: Array<{ query: string; activeIndex: number }> = []
  const handle = createJsonArtifactSearchHandle({ content: CONTENT, kind: 'json', onChange: (state) => seen.push(state) })
  expect(handle.setQuery('riptide')).toBe(1)
  handle.setActiveIndex(2)
  handle.clear()
  expect(seen).toEqual([
    { query: 'riptide', activeIndex: 0 },
    { query: 'riptide', activeIndex: 2 },
    { query: '', activeIndex: 0 },
  ])
})
