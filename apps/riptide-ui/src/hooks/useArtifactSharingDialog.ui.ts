import { effectivePublicPermission } from '@humanlayer/db/artifact-public-permission'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'

import { trackArtifactSharingDialogOpened } from '@/components/artifact-sharing/artifact-sharing-analytics'
import { SyncBridge } from '@/effect-ui/bridge-keys'

import { type ArtifactSharingDialogTarget, useArtifactSharingDialogStore } from './stores/artifactSharingDialogStore'
import { useSettingsStore } from './stores/settingsStore'

// `useArtifactSharingDialog().openSharingDialog(target)`, for a Command body: tracks the open, then opens the dialog.
export const openSharingDialog = (target: ArtifactSharingDialogTarget): Effect.Effect<void> =>
	Effect.sync(() => {
		const sync = readBridge(SyncBridge)
		if (sync === null) {
			throw new Error('openSharingDialog must be used within a SyncProvider')
		}
		const artifact = sync.artifactsMetadataCollection.state.get(target.artifactId)
		trackArtifactSharingDialogOpened({
			artifactId: target.artifactId,
			source: target.source,
			publicPermission: artifact
				? effectivePublicPermission(artifact, {
						publicLinksAllowed:
							useSettingsStore.getState().orgSettings.enableCreatingPubliclyShareableLinks,
					})
				: 'off',
		})
		useArtifactSharingDialogStore.getState().openDialog(target)
	})
