import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { TaskWorkspaceSetupView } from '@/hooks/live-queries/useTaskWorkspaceSetup'

import { WiredWorkspaceSetupStatus as WiredWorkspaceSetupStatusUi } from './WiredWorkspaceSetupStatus.ui'

export function WiredWorkspaceSetupStatus({
	taskId,
	taskName,
	setup,
	workspaceSpec,
	hasSession,
	localPath,
	renderEditTrigger = false,
}: {
	taskId: string
	taskName: string
	setup: TaskWorkspaceSetupView
	workspaceSpec?: WorkspaceSpec | null
	hasSession?: boolean
	localPath?: string
	renderEditTrigger?: boolean
}) {
	return (
		<Island
			component={WiredWorkspaceSetupStatusUi}
			props={{ taskId, taskName, setup, workspaceSpec, hasSession, localPath, renderEditTrigger }}
		/>
	)
}
