import type { ModelOption } from '@humanlayer/ui/components/draft-launcher-form'
import type { PermissionsModeNoBypass } from '@humanlayer/ui/constants/permission-modes'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Content } from '@tiptap/core'
import type { FC } from 'react'

import {
	DraftLauncherFormWrapper as DraftLauncherFormWrapperUi,
	DraftLauncherFormWrapperEvents,
} from './draft-launcher-form.ui'

export interface DraftLauncherFormWrapperProps {
	initialTitle?: string
	initialWorkingDir?: string
	initialContent?: Content | null
	initialModel?: ModelOption
	recentDirectories?: string[]
	pendingUploadCount?: number
	/** Show the update-task-dir checkbox (simulates a valid, non-matching working directory) */
	showUpdateTaskDirCheckbox?: boolean
	/** Initial value of the update-task-dir checkbox */
	initialUpdateTaskDir?: boolean
	/** Label for the update-task-dir checkbox */
	updateTaskDirCheckboxLabel?: string
	onLaunch?: (data: {
		title: string
		workingDir: string
		content: Content | null
		model: ModelOption
		bypassEnabled: boolean
		permissionsMode: PermissionsModeNoBypass
	}) => void
	onDiscard?: () => void
}

export const DraftLauncherFormWrapper: FC<DraftLauncherFormWrapperProps> = ({
	initialTitle,
	initialWorkingDir,
	initialContent,
	initialModel,
	recentDirectories,
	pendingUploadCount,
	showUpdateTaskDirCheckbox,
	initialUpdateTaskDir,
	updateTaskDirCheckboxLabel,
	onLaunch,
	onDiscard,
}) => (
	<Island
		component={DraftLauncherFormWrapperUi}
		props={{
			initialTitle,
			initialWorkingDir,
			initialContent,
			initialModel,
			recentDirectories,
			pendingUploadCount,
			showUpdateTaskDirCheckbox,
			initialUpdateTaskDir,
			updateTaskDirCheckboxLabel,
		}}
		onEmit={(event) =>
			DraftLauncherFormWrapperEvents.match(event, {
				Launched: ({ title, workingDir, content, model, bypassEnabled, permissionsMode }) =>
					// SAFETY: the wrapper's model only ever holds a ModelOption (its initialModel or one the form picked).
					onLaunch?.({
						title,
						workingDir,
						content,
						model: model as ModelOption,
						bypassEnabled,
						permissionsMode,
					}),
				Discarded: () => onDiscard?.(),
			})
		}
	/>
)
