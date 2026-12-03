import type { Html } from '@effect/ui/html'

import { ArtifactRaw } from '../artifact-raw.ui'
import { findJsonTreeMatches, type JsonArtifactSearchHandle, type JsonArtifactSearchMatch } from './json-artifact-search'
import { parseJsonArtifact, parseJsonlArtifact } from './json-artifact-parser'
import { JsonTree } from './json-tree.ui'
import { buildJsonTreeModel, buildJsonlTreeModel, type JsonTreeModelResult } from './json-tree-model'

export interface JsonArtifactViewProps {
  content: string
  kind?: 'json' | 'jsonl'
}

type Parsed = ReturnType<typeof parseJsonArtifact> | ReturnType<typeof parseJsonlArtifact>
interface Analysis {
  readonly parsed: Parsed
  readonly model: JsonTreeModelResult | null
}

const MAX_CACHED_ANALYSES = 8

// React kept these in `useMemo`. `JsonTree` starts over when its `model` is a different object and caches by the identity of `matches`, so a view that is drawn again must hand it the same ones.
const analysesByKind = { json: new Map<string, Analysis>(), jsonl: new Map<string, Analysis>() }

const analysisOf = (content: string, kind: 'json' | 'jsonl'): Analysis => {
  const cache = analysesByKind[kind]
  const cached = cache.get(content)
  if (cached !== undefined) {
    return cached
  }
  const parsed = kind === 'jsonl' ? parseJsonlArtifact(content) : parseJsonArtifact(content)
  const analysis: Analysis = { parsed, model: modelOf(parsed) }
  if (cache.size >= MAX_CACHED_ANALYSES) {
    const oldest = cache.keys().next()
    if (!oldest.done) {
      cache.delete(oldest.value)
    }
  }
  cache.set(content, analysis)
  return analysis
}

const modelOf = (parsed: Parsed): JsonTreeModelResult | null => {
  if (parsed.kind === 'value') {
    return buildJsonTreeModel(parsed.value)
  }
  if (parsed.kind === 'records') {
    return buildJsonlTreeModel(parsed.records)
  }
  return null
}

const matchesByModel = new WeakMap<object, { readonly query: string; readonly matches: JsonArtifactSearchMatch[] }>()

const matchesOf = (model: JsonTreeModelResult | null, query: string): JsonArtifactSearchMatch[] => {
  if (model?.kind !== 'model') {
    return []
  }
  const cached = matchesByModel.get(model)
  if (cached !== undefined && cached.query === query) {
    return cached.matches
  }
  const matches = findJsonTreeMatches(model, query)
  matchesByModel.set(model, { query, matches })
  return matches
}

/** How many matches `query` has in `content`: what the React handle's `setQuery` returned. */
export const countJsonArtifactMatches = (content: string, kind: 'json' | 'jsonl', query: string): number =>
  matchesOf(analysisOf(content, kind).model, query).length

/**
 * The React `ref` handle for a caller that owns the search state: `setQuery` reports the match count at once and
 * hands the new `{ query, activeIndex }` to `onChange`, which the caller keeps and passes back to `JsonArtifactView`.
 */
export const createJsonArtifactSearchHandle = (input: {
  readonly content: string
  readonly kind: 'json' | 'jsonl'
  readonly onChange: (state: { readonly query: string; readonly activeIndex: number }) => void
}): JsonArtifactSearchHandle => {
  let query = ''
  let activeIndex = 0
  return {
    setQuery(nextQuery) {
      query = nextQuery
      activeIndex = 0
      input.onChange({ query, activeIndex })
      return countJsonArtifactMatches(input.content, input.kind, nextQuery)
    },
    setActiveIndex(index) {
      activeIndex = index
      input.onChange({ query, activeIndex })
    },
    clear() {
      query = ''
      activeIndex = 0
      input.onChange({ query, activeIndex })
    },
  }
}

// `JsonArtifactView(h, { content, kind?, query?, activeIndex? })`. React's `ref` handle becomes the `query` and `activeIndex` props (see `createJsonArtifactSearchHandle`).
export const JsonArtifactView = <Msg>(
  h: Html.H<Msg>,
  input: JsonArtifactViewProps & { readonly query?: string | undefined; readonly activeIndex?: number | undefined },
) => {
  const { content, kind = 'json', query = '', activeIndex = 0 } = input
  const { parsed, model } = analysisOf(content, kind)

  const fallback = parsed.kind === 'fallback' ? parsed : model?.kind === 'fallback' ? model : null
  if (fallback) {
    return h.div
      .class('bg-background text-foreground')
      .children(
        h.p
          .attrs({ role: 'status' })
          .class('border-b border-border bg-muted px-4 py-2 font-mono text-xs text-muted-foreground')
          .children(fallback.message),
        ArtifactRaw(h, { content }),
      )
  }
  if (!model || model.kind !== 'model') {
    return null
  }
  return h.div.class('h-full min-h-0').children(
    JsonTree(h, {
      props: { model, matches: matchesOf(model, query), activeMatchIndex: activeIndex },
    }),
  )
}
