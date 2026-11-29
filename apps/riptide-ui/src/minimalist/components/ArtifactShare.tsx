import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ArtifactShare as ArtifactSharePort, ArtifactShareEvents } from '@/minimalist/components/ArtifactShare.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/** Who can open the artifact's link, and the link itself. */
export function ArtifactShare({ artifactId, taskId }: { artifactId: string; taskId: string }) {
	const { showToast } = useUi()
	return (
		<Island
			component={ArtifactSharePort}
			props={{ artifactId, taskId }}
			onEmit={(event) =>
				ArtifactShareEvents.match(event, {
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}
