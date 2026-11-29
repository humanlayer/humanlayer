import type { ArtifactPublicPermission } from '@humanlayer/db/artifact-public-permission'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	ArtifactSharingDialog as ArtifactSharingDialogUi,
	ArtifactSharingDialogEvents,
} from './ArtifactSharingDialog.ui'

interface ArtifactSharingDialogProps {
	open: boolean
	fileName: string
	organizationName: string
	permission: ArtifactPublicPermission
	canEditPermission: boolean
	publicSharingEnabled: boolean
	isPending: boolean
	canCopy: boolean
	onOpenChange: (open: boolean) => void
	onPermissionChange: (permission: ArtifactPublicPermission) => void
	onCopyLink: () => void
}

export function ArtifactSharingDialog({
	open,
	fileName,
	organizationName,
	permission,
	canEditPermission,
	publicSharingEnabled,
	isPending,
	canCopy,
	onOpenChange,
	onPermissionChange,
	onCopyLink,
}: ArtifactSharingDialogProps) {
	return (
		<Island
			component={ArtifactSharingDialogUi}
			props={{
				open,
				fileName,
				organizationName,
				permission,
				canEditPermission,
				publicSharingEnabled,
				isPending,
				canCopy,
			}}
			onEmit={(event) =>
				ArtifactSharingDialogEvents.match(event, {
					RequestedClose: () => onOpenChange(false),
					RequestedPermission: ({ permission }) => onPermissionChange(permission),
					RequestedCopyLink: () => onCopyLink(),
				})
			}
		/>
	)
}
