import { Island } from '@humanlayer/ui/effect-ui/Island'

import { type LauncherV3Command, type LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'

import type { LauncherV3DraftController } from './drafts/useLauncherV3DraftController'
import { LauncherV3Form as LauncherV3FormUi, LauncherV3FormEvents } from './LauncherV3Form.ui'
import type { LauncherV3Operations } from './progress/LauncherProgress'

export interface LauncherV3FormProps {
	defaultValues?: Partial<LauncherV3FormValues>
	onSubmit: (command: LauncherV3Command) => void | Promise<void>
	operations: LauncherV3Operations
	onBack: () => void
	disabled?: boolean
	getPresignedUploadUrl: (input: {
		taskId: string
		fileName: string
		contentType: string
	}) => Promise<{ uploadUrl: string }>
	draftController: LauncherV3DraftController
}

export function LauncherV3Form({
	defaultValues,
	onSubmit,
	operations,
	onBack,
	disabled = false,
	getPresignedUploadUrl,
	draftController,
}: LauncherV3FormProps) {
	return (
		<Island
			component={LauncherV3FormUi}
			props={{ defaultValues, onSubmit, operations, disabled, getPresignedUploadUrl, draftController }}
			islandKey="launcher-v3-form"
			onEmit={(event) =>
				LauncherV3FormEvents.match(event, {
					RequestedBack: () => onBack(),
				})
			}
		/>
	)
}
