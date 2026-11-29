import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useQuery } from '@tanstack/react-query'

import { useMountEffect } from '@/hooks/useMountEffect'
import { useRiptideApi } from '@/orpc/client'

import { WiredProjectWorkspaceTab as WiredProjectWorkspaceTabUi } from './WiredProjectWorkspaceTab.ui'

type WorkspaceStatus = RiptideApiOutputs['projectWorkspaces']['getStatus']

const repositoriesIn = (status: WorkspaceStatus) =>
	status.materializations.flatMap((materialization) => materialization.repositories)

export function WiredProjectWorkspaceTab({ taskId }: { taskId: string }) {
	return (
		<Island component={WiredProjectWorkspaceTabUi} props={{ taskId }} islandKey={`project-workspace-${taskId}`} />
	)
}

export function ProjectWorkspaceAttentionMonitor({
	taskId,
	onNeedsAttention,
}: {
	taskId: string
	onNeedsAttention: () => void
}) {
	const { queryClient: api } = useRiptideApi()
	const statusQuery = useQuery({
		...api.projectWorkspaces.getStatus.queryOptions({ input: { taskId } }),
		refetchInterval: (query) =>
			query.state.data &&
			repositoriesIn(query.state.data).every((repository) => repository.status.status === 'done')
				? false
				: 1_000,
	})
	return statusQuery.data &&
		repositoriesIn(statusQuery.data).some((repository) => repository.status.error !== null) ? (
		<ProjectWorkspaceAttentionApplier onApply={onNeedsAttention} />
	) : null
}

function ProjectWorkspaceAttentionApplier({ onApply }: { onApply: () => void }) {
	useMountEffect(onApply)
	return null
}
