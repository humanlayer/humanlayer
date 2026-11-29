import { Island } from '@humanlayer/ui/effect-ui/Island'

import { WiredMobileTaskOwnerControl as WiredMobileTaskOwnerControlUi } from './WiredMobileTaskOwnerControl.ui'

interface WiredMobileTaskOwnerControlProps {
	taskId: string
	taskName: string
	resourceOwnerUserId: string
}

export function WiredMobileTaskOwnerControl({
	taskId,
	taskName,
	resourceOwnerUserId,
}: WiredMobileTaskOwnerControlProps) {
	return <Island component={WiredMobileTaskOwnerControlUi} props={{ taskId, taskName, resourceOwnerUserId }} />
}
