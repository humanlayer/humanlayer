import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { LauncherV3DraftPersistence } from '@/modules/launcher-v3/launcher-v3-drafts'

import type { LauncherV3FormProps } from './LauncherV3Form'
import { LauncherV3LaunchWired as LauncherV3LaunchWiredUi } from './LauncherV3LaunchWired.ui'

export interface LauncherV3LaunchWiredProps extends Omit<
	LauncherV3FormProps,
	'onSubmit' | 'operations' | 'onBack' | 'draftController' | 'getPresignedUploadUrl'
> {
	initialDraftId?: string
	draftPersistence: LauncherV3DraftPersistence
}

export function LauncherV3LaunchWired({
	initialDraftId,
	draftPersistence,
	defaultValues,
	disabled,
}: LauncherV3LaunchWiredProps) {
	return (
		<Island
			component={LauncherV3LaunchWiredUi}
			props={{ initialDraftId, draftPersistence, defaultValues, disabled }}
			islandKey="launcher-v3-launch"
		/>
	)
}
