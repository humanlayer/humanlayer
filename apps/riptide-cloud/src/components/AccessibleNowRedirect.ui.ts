import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema } from 'effect'

import { SyncBridge } from '@/effect-ui/bridge-keys'

const AccessibleNowRedirectMessage = UiSchema.TaggedEnum({ AskedForRefetch: {} })

// The artifact is now accessible, but a query-backed collection may still hold the previous empty predicate result.
// Ask the collection to refresh its active queries instead of guessing at its TanStack Query keys.
const RefetchArtifacts = Mount.make('cloud/accessible-now-redirect/RefetchArtifacts', { args: {} }, () =>
	Effect.sync(() => {
		const artifactsCollection = readBridge(SyncBridge)?.artifactsCollection
		if (artifactsCollection !== undefined && 'refetch' in artifactsCollection.utils) {
			void artifactsCollection.utils.refetch()
		}
		return AccessibleNowRedirectMessage.AskedForRefetch()
	}),
)

// The loading screen shown once access was granted: `AccessibleNowRedirect(h, { key? })`.
export const AccessibleNowRedirect = Html.component({
	name: 'AccessibleNowRedirect',
	model: Schema.Struct({}),
	message: AccessibleNowRedirectMessage,
}).make({
	init: ($) => $.set({}),
	update: {
		AskedForRefetch: ($) => $.model,
	},
	view: (h) =>
		h.div
			.class('flex items-center justify-center h-full')
			.onMount(RefetchArtifacts({}))
			.children(
				h.div
					.class('flex flex-col items-center gap-3 text-sm text-muted-foreground')
					.children(
						SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8' }),
						h.span.children('Loading artifact...'),
					),
			),
})
