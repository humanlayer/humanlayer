import { Mount } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { cn } from '@humanlayer/ui/lib/utils'

import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

// True in the artifact viewer store for as long as the surface is in the document.
const TrackSidebarViewerMounted = Mount.makeStream('TrackSidebarViewerMounted', {}, () =>
	heldStream({
		hold: () => {
			useArtifactViewerStore.getState().setSidebarViewerMounted(true)
			return () => {
				useArtifactViewerStore.getState().setSidebarViewerMounted(false)
			}
		},
	}),
)

// `SidebarArtifactFocusSurface(h, { fullscreen }).ref(SurfaceRef).children(...)`: the focus surface of the sidebar artifact list and viewer.
// The caller chains `.ref(...)` (React's `containerRef`) and the children. The element's one mount is the store flag, so a caller can't add another.
export const SidebarArtifactFocusSurface = <Msg>(
	h: Html.H<Msg>,
	input?: { readonly fullscreen?: boolean | undefined },
) => {
	const fullscreen = input?.fullscreen ?? false
	return h.div
		.attrs({
			'data-right-pane-focus-surface': fullscreen ? 'fullscreen' : 'sidebar',
			'data-focus-area': fullscreen ? 'RIGHT_PANE' : undefined,
			tabindex: '-1',
		})
		.class(
			cn(
				'flex flex-col h-full outline-none focus-visible:outline-none',
				fullscreen && 'fixed inset-0 z-50 bg-background',
			),
		)
		.onMount(TrackSidebarViewerMounted())
}
