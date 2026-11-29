/**
 * LargeWorkspaceConfirmDialog.tsx
 *
 * Dialog component for confirming creation of multiple worktrees.
 */

import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import {
	LargeWorkspaceConfirmDialog as LargeWorkspaceConfirmDialogUi,
	LargeWorkspaceConfirmDialogEvents,
} from './LargeWorkspaceConfirmDialog.ui'

export interface LargeWorkspaceConfirmDialogProps {
	open: boolean
	repoCount: number
	onAllowThisTime: () => void
	onAlwaysAllow: () => void
	onCancel: () => void
}

export const LargeWorkspaceConfirmDialog: FC<LargeWorkspaceConfirmDialogProps> = ({
	open,
	repoCount,
	onAllowThisTime,
	onAlwaysAllow,
	onCancel,
}) => (
	<Island
		component={LargeWorkspaceConfirmDialogUi}
		props={{ open, repoCount }}
		onEmit={(event) =>
			LargeWorkspaceConfirmDialogEvents.match(event, {
				AllowedThisTime: onAllowThisTime,
				AlwaysAllowed: onAlwaysAllow,
				Cancelled: onCancel,
			})
		}
	/>
)
