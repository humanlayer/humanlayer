import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { WorkspaceLaunchChoice } from '@/lib/workspace-launch'

import {
	WorkspaceDirectorySelector as WorkspaceDirectorySelectorUi,
	WorkspaceDirectorySelectorEvents,
} from './WorkspaceDirectorySelector.ui'

interface WorkspaceDirectorySelectorProps {
	/** Current working-directory value; matched against choice paths for the checked state */
	value?: string
	onChange?: (path: string) => void
	/** Fired with the committed path on selection/close so existing blur validation runs */
	onBlur?: (path: string) => void
	choices: WorkspaceLaunchChoice[]
	/** Browse/validate the local filesystem while editing (Tauri + colocated host only) */
	enableFilesystemBrowsing?: boolean
	placeholder?: string
	className?: string
	disabled?: boolean
	/** The selected path is the planned task worktree and does not exist on this host yet. */
	pendingWorkspaceSetup?: boolean
}

/**
 * Working-directory selector for multi-repo workspace tasks. Closed, it's a
 * combobox-style button showing the selected workspace launch location
 * (workspace root / a repo, primary flagged) or a custom path. Clicking it
 * swaps the button for an editable input pre-filled with the full path —
 * the old free-text directory field — anchored to a dropdown of the
 * workspace locations plus a "Custom" row. Edits flow into the form live
 * (moving the check to Custom) and surface filesystem completions, with the
 * previous field's arrow/Enter/Tab keyboard handling.
 */
export function WorkspaceDirectorySelector({
	value,
	onChange,
	onBlur,
	choices,
	enableFilesystemBrowsing = false,
	placeholder = 'Select a directory to work in...',
	className,
	disabled = false,
	pendingWorkspaceSetup = false,
}: WorkspaceDirectorySelectorProps) {
	return (
		<Island
			component={WorkspaceDirectorySelectorUi}
			props={{
				value,
				choices,
				enableFilesystemBrowsing,
				placeholder,
				class: className,
				disabled,
				pendingWorkspaceSetup,
			}}
			onEmit={(event) =>
				WorkspaceDirectorySelectorEvents.match(event, {
					RequestedPath: ({ path }) => onChange?.(path),
					CommittedPath: ({ path }) => onBlur?.(path),
				})
			}
		/>
	)
}
