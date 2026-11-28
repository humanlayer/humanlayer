import type { Html } from '@effect/ui/html'

import { cn } from '../../lib/utils'

// The caller chains `.ref(...)` / `.onMount(...)` on the returned builder where React passed `ref`, and `.children(...)` for the document.
export const ArtifactDocument = <Msg>(h: Html.H<Msg>, input: { readonly class?: string | undefined } = {}) =>
	h.section.attr('aria-label', 'Artifact document').class(cn('artifact-viewer-v2-document', input.class))
