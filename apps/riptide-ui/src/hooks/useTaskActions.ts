import { createTaskActions } from '@/actions/tasks'
import {
	type SyncContextValue,
	type SyncInternalContextValue,
	useSync,
	useSyncInternal,
} from '@/components/providers/SyncProvider'
import { useRiptideApi } from '@/orpc/client'

/**
 * Hook to access task mutation actions with optimistic updates.
 * Provides actions like updateTaskName, archiveTask, etc.
 */
export function useTaskActions() {
	const sync = useSync()
	const syncInternal = useSyncInternal()
	const { client } = useRiptideApi()

	return buildTaskActions(sync, syncInternal, client)
}

/** The hook's body over plain values, for code that reads them from the bridges instead of React contexts. */
export function buildTaskActions(
	{ tasksCollection, sessionsCollection, taskOrganizationAclsCollection }: SyncContextValue,
	{ confirmTx }: SyncInternalContextValue,
	client: ReturnType<typeof useRiptideApi>['client'],
) {
	return createTaskActions(
		tasksCollection,
		sessionsCollection,
		taskOrganizationAclsCollection,
		{
			tasks: {
				create: (input) => client.tasks.create(input),
				createDraft: (input) => client.tasks.createDraft(input),
				update: (input) => client.tasks.update(input),
				archive: (input) => client.tasks.archive(input),
				reassignOwner: (input) => client.tasks.reassignOwner(input),
			},
		},
		confirmTx.tasks,
		confirmTx.sessions,
		{
			tasks: confirmTx.tasks,
			sessions: confirmTx.sessions,
			conversationEvents: confirmTx.conversationEvents,
			approvals: confirmTx.approvals,
			queuedMessages: confirmTx.queuedMessages,
			artifacts: confirmTx.artifacts,
			artifactsMetadata: confirmTx.artifactsMetadata,
			artifactComments: confirmTx.artifactComments,
			diffComments: confirmTx.diffComments,
			taskUserAcls: confirmTx.taskUserAcls,
			taskOrganizationAcls: confirmTx.taskOrganizationAcls,
		},
	)
}
