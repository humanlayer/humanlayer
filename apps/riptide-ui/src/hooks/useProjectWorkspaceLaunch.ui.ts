import { Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { deriveProjectWorkspaceLaunchState, type ProjectWorkspaceLaunchState } from '@/lib/project-workspace-launch'

// `useProjectWorkspaceLaunch(input)` as a Stream: null when the task is not project-backed or no host is selected.
//   Subscription.make('launch', [taskId, workspaceId, hostId], ([taskId, workspaceId, hostId]) =>
//     projectWorkspaceLaunchStream({ taskId, workspaceId, hostId }).pipe(Stream.map(toMessage)))
export const projectWorkspaceLaunchStream = (input: {
	readonly taskId: string | null
	readonly workspaceId: string | null
	readonly hostId: string
}): Stream.Stream<ProjectWorkspaceLaunchState | null> => {
	const enabled = input.taskId !== null && input.workspaceId !== null && input.hostId !== ''
	return apiQueryStream(({ queryClient: api }) => ({
		...api.projectWorkspaces.repositorySources.get.queryOptions({
			input: { taskId: input.taskId ?? '', hostId: input.hostId },
		}),
		enabled,
	})).pipe(
		Stream.map((query) =>
			enabled ? deriveProjectWorkspaceLaunchState({ data: query.data, error: query.error }) : null,
		),
	)
}
