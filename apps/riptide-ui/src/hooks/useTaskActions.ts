import { createTaskActions } from '@/actions/tasks'
import type { SyncContextValue, SyncInternalContextValue } from '@/components/providers/SyncProvider.ui'
import type { RiptideApiClient } from '@/orpc/client'

/** Task mutation actions with optimistic updates, built from the sync collections and the API client. */
export function buildTaskActions(
	{ tasksCollection, sessionsCollection, taskOrganizationAclsCollection }: SyncContextValue,
	{ confirmTx }: SyncInternalContextValue,
	client: RiptideApiClient,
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
