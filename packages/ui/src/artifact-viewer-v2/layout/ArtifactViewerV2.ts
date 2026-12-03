import type { Html } from '@effect/ui/html'

import { cn } from '../../lib/utils'

import '../artifact-viewer-v2.css'

// The caller chains `.ref(...)` / `.onMount(...)` on the returned builder where React passed `ref`, and `.children(...)` for the content.
export const ArtifactViewerV2 = <Msg>(h: Html.H<Msg>, input: { readonly class?: string | undefined } = {}) =>
	h.div.class(cn('artifact-viewer-v2', input.class))
