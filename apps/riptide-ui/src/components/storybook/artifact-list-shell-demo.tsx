import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { SessionArtifact } from '@/utils/sidebar-transforms'

import {
	ArtifactListPopoverShell as ArtifactListPopoverShellUi,
	ArtifactListPopoverShellDemo as ArtifactListPopoverShellDemoUi,
} from './artifact-list-shell-demo.ui'

interface ArtifactListPopoverShellProps {
	artifacts: SessionArtifact[]
	selectedArtifactId: string | null
	onArtifactSelect: (id: string) => void
}

export function ArtifactListPopoverShell({
	artifacts,
	selectedArtifactId,
	onArtifactSelect,
}: ArtifactListPopoverShellProps) {
	return (
		<Island
			component={ArtifactListPopoverShellUi}
			props={{ artifacts, selectedArtifactId }}
			onEmit={(event) => onArtifactSelect(event.id)}
		/>
	)
}

export function ArtifactListPopoverShellDemo({ artifacts }: { artifacts: SessionArtifact[] }) {
	return <Island component={ArtifactListPopoverShellDemoUi} props={{ artifacts }} />
}
