import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { JsonArtifactView } from '../../components/json-artifact/json-artifact-view.ui'
import { getArtifactRendererKind, isJsonlFile } from '../../lib/file-types'
import type { ArtifactSearchCurrentMatch } from '../../markdown-viewer/useArtifactSearch.ui'
import { RawArtifactView } from './RawArtifactView.ui'

// Selects the V2 document renderer for the active file type and view mode:
// `ArtifactViewerDisplay(h, { content, fileName, viewMode, renderedMarkdown, searchQuery?, searchCurrentMatch?, structuredSearch? })`.
// `renderedMarkdown` is the child to draw for markdown (React's ReactNode prop). React's `structuredSearchRef` handle becomes `structuredSearch`, the query and active index the JSON tree shows (see `createJsonArtifactSearchHandle`).
// Returns what to place in the caller's `.children(...)`.
export const ArtifactViewerDisplay = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly content: string
    readonly fileName: string
    readonly viewMode: 'rendered' | 'raw'
    readonly renderedMarkdown: C
    readonly searchQuery?: string | undefined
    readonly searchCurrentMatch?: ArtifactSearchCurrentMatch | null | undefined
    readonly structuredSearch?: { readonly query: string; readonly activeIndex: number } | undefined
  },
) => {
  const rendererKind = getArtifactRendererKind(input.fileName, input.viewMode)

  if (rendererKind === 'json-tree') {
    return JsonArtifactView(h, {
      content: input.content,
      kind: isJsonlFile(input.fileName) ? 'jsonl' : 'json',
      query: input.structuredSearch?.query,
      activeIndex: input.structuredSearch?.activeIndex,
    })
  }

  if (rendererKind === 'markdown') {
    return input.renderedMarkdown
  }

  return RawArtifactView(h, {
    content: input.content,
    fileName: input.fileName,
    searchQuery: input.searchQuery,
    searchCurrentMatch: input.searchCurrentMatch,
  })
}
