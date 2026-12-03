import type { Html } from '@effect/ui/html'

import { ArtifactRaw } from '../../components/artifact-raw.ui'
import { cn } from '../../lib/utils'
import type { ArtifactSearchCurrentMatch } from '../../markdown-viewer/useArtifactSearch.ui'

// Read-only current-source view for Artifact Viewer V2: `RawArtifactView(h, { content, fileName?, class?, searchQuery?, searchCurrentMatch? })`.
export const RawArtifactView = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly content: string
    readonly fileName?: string | undefined
    readonly class?: string | undefined
    readonly searchQuery?: string | undefined
    readonly searchCurrentMatch?: ArtifactSearchCurrentMatch | null | undefined
  },
) =>
  ArtifactRaw(h, {
    content: input.content,
    fileName: input.fileName,
    class: cn('artifact-viewer-v2-raw', input.class),
    searchQuery: input.searchQuery,
    searchCurrentMatch: input.searchCurrentMatch,
    showCommentBadges: false,
  })
