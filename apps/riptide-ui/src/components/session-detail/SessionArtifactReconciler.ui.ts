import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

export const SessionArtifactReconcilerProps = Schema.Struct({
	// The `artifactId` search param: a deep link owns the selection, so there is nothing to reconcile.
	deepLinkArtifactId: Schema.optional(Schema.String),
	sidebarTab: Schema.String,
	savedArtifactId: Schema.NullOr(Schema.String),
})

interface ReconcileInput {
	readonly deepLinkArtifactId?: string | undefined
	readonly sidebarTab: string
	readonly savedArtifactId: string | null
}

// Without this, `selectedArtifactId` would stay pointed at the previously viewed session's artifact, leaving the "Send & Resolve" button
// and the artifact sidebar showing a stale artifact.
export const reconcileArtifactSelection = ({ deepLinkArtifactId, sidebarTab, savedArtifactId }: ReconcileInput) =>
	Effect.sync(() => {
		if (deepLinkArtifactId) {
			return
		}
		const { setSelectedArtifactId } = useArtifactViewerStore.getState()
		if (sidebarTab === 'artifacts' && savedArtifactId) {
			// Content restoration is independent from the globally persisted panel size.
			setSelectedArtifactId(savedArtifactId, { claimFocus: false })
			return
		}
		// Clear any artifact selection carried over from the previous session. The saved tab remains unchanged, including an empty Artifacts tab.
		setSelectedArtifactId(null)
	})

export const ReconcileArtifactSelection = Command.make(
	'app/session-detail/ReconcileArtifactSelection',
	{
		args: {
			deepLinkArtifactId: Schema.optional(Schema.String),
			sidebarTab: Schema.String,
			savedArtifactId: Schema.NullOr(Schema.String),
		},
	},
	(input) => reconcileArtifactSelection(input).pipe(Effect.as(Component.noop)),
)

// Reconciles the global, persisted artifact-viewer selection with the current session, once when it mounts.
// Mount it with `key: sessionId`. Draws nothing.
export const SessionArtifactReconciler = Html.component({
	name: 'SessionArtifactReconciler',
	props: SessionArtifactReconcilerProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: ($) => $.set({}).run(ReconcileArtifactSelection.make($.props)),
	update: ($) => $.model,
	view: (h) => h.text(''),
})
