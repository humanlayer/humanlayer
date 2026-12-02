import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { and, createOptimisticAction, eq } from '@tanstack/db'
import type { Stream } from 'effect'

import type { TaskUserSettingsCollection } from '@/collections/electric/task-user-settings'
import type { TasksCollection } from '@/collections/electric/tasks'
import type { QueryTaskUserSettingsCollection } from '@/collections/query/task-user-settings'
import type { QueryTasksCollection } from '@/collections/query/tasks'
import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import type { RiptideApiClient } from '@/orpc/client'

export interface TaskLike {
	id: string
	organization_id: string
	resource_owner_user_id?: string | null
	auto_advance_questions_to_research: boolean
	auto_advance_research_to_design: boolean
	auto_advance_plan_to_worktree: boolean
	auto_advance_worktree_to_implementation: boolean
	auto_advance_implementation_to_pr: boolean
	slack_notifications_muted: boolean
}

// The current user's task_user_settings for this task, as a live-query Stream (Model field:
// `opaque<LiveQueryRead<...>>()`, initial `noLiveQueryRead()`). It reads the sync context's collection, which is the one
// every caller of the hook passed:
//   Subscription.make('taskUserSettings', [taskId ?? null, userId ?? null], ([taskId, userId]) =>
//     taskUserSettingsStream(taskId ?? undefined, userId ?? undefined).pipe(Stream.map((read) => Message.ChangedUserSettings({ read }))))
export const taskUserSettingsStream = (taskId: string | undefined, userId: string | undefined) =>
	syncLiveQueryStream((q, { taskUserSettingsCollection }) => {
		if (!taskId || !userId) {
			return undefined
		}
		return q
			.from({ settings: taskUserSettingsCollection })
			.where(({ settings }) => and(eq(settings.task_id, taskId), eq(settings.user_id, userId)))
	})

export type TaskUserSettingsRow = NonNullable<Stream.Success<ReturnType<typeof taskUserSettingsStream>>['data']>[number]

// `useSyncInternal()`, read when a mutation settles so it confirms against the collection's current mode.
const readConfirmTx = () => {
	const internal = readBridge(SyncInternalBridge)
	if (!internal) {
		throw new Error('useSyncInternal must be used within a SyncProvider')
	}
	return internal.confirmTx
}

export const isTaskOwner = (task: TaskLike | undefined, userId: string | undefined): boolean =>
	!!task && !!userId && task.resource_owner_user_id === userId

// The hook's value minus its actions: `taskSettingsOf(task, userId, read.data?.[0])` in `view`.
export const taskSettingsOf = (
	task: TaskLike | undefined,
	userId: string | undefined,
	userSettings: TaskUserSettingsRow | undefined,
) => {
	const isOwner = isTaskOwner(task, userId)

	// Resolve effective auto-advance values: user override ?? task-level
	const settings = (() => {
		if (!task) {
			return {
				autoAdvanceQuestionsToResearch: false,
				autoAdvanceResearchToDesign: false,
				autoAdvancePlanToWorktree: false,
				autoAdvanceWorktreeToImplementation: false,
				autoAdvanceImplementationToPr: false,
				slackNotificationsMuted: false,
			}
		}
		if (isOwner) {
			return {
				autoAdvanceQuestionsToResearch: task.auto_advance_questions_to_research,
				autoAdvanceResearchToDesign: task.auto_advance_research_to_design,
				autoAdvancePlanToWorktree: task.auto_advance_plan_to_worktree,
				autoAdvanceWorktreeToImplementation: task.auto_advance_worktree_to_implementation,
				autoAdvanceImplementationToPr: task.auto_advance_implementation_to_pr,
				slackNotificationsMuted: task.slack_notifications_muted,
			}
		}
		return {
			autoAdvanceQuestionsToResearch:
				userSettings?.auto_advance_questions_to_research ?? task.auto_advance_questions_to_research,
			autoAdvanceResearchToDesign:
				userSettings?.auto_advance_research_to_design ?? task.auto_advance_research_to_design,
			autoAdvancePlanToWorktree:
				userSettings?.auto_advance_plan_to_worktree ?? task.auto_advance_plan_to_worktree,
			autoAdvanceWorktreeToImplementation:
				userSettings?.auto_advance_worktree_to_implementation ?? task.auto_advance_worktree_to_implementation,
			autoAdvanceImplementationToPr:
				userSettings?.auto_advance_implementation_to_pr ?? task.auto_advance_implementation_to_pr,
			slackNotificationsMuted: task.slack_notifications_muted,
		}
	})()

	return {
		settings,
		isOwner,
		userWorkingDirectory: isOwner ? null : (userSettings?.working_directory ?? null),
		userHostId: userSettings?.host_id ?? null,
		userWorkspaceBaseDirectory: userSettings?.workspace_base_directory ?? null,
		hasUserSettings: !isOwner && !!userSettings,
	}
}

export interface TaskSettingsActionsInput {
	readonly task: TaskLike | undefined
	readonly userId: string | undefined
	readonly userSettings: TaskUserSettingsRow | undefined
	readonly taskUserSettingsCollection: TaskUserSettingsCollection | QueryTaskUserSettingsCollection
	readonly tasksCollection: TasksCollection | QueryTasksCollection
	readonly api: Pick<RiptideApiClient, 'tasks'>
}

// The hook's three optimistic actions, built from what the Model holds when the user acts: in a Command body,
// `Effect.tryPromise(() => taskSettingsActionsOf(input).updateAutoAdvance({ taskId, ... }).isPersisted.promise)`.
export const taskSettingsActionsOf = ({
	task,
	userId,
	userSettings,
	taskUserSettingsCollection,
	tasksCollection,
	api,
}: TaskSettingsActionsInput) => {
	const isOwner = isTaskOwner(task, userId)

	// Optimistic update for default working directory
	const updateDefaultWorkingDirectory = createOptimisticAction<{
		taskId: string
		defaultWorkingDirectory: string
	}>({
		onMutate: ({ taskId, defaultWorkingDirectory }) => {
			if (isOwner) {
				tasksCollection.update(taskId, (draft) => {
					draft.default_working_directory = defaultWorkingDirectory
				})
			} else if (userSettings) {
				taskUserSettingsCollection.update(userSettings.id, (draft) => {
					draft.working_directory = defaultWorkingDirectory
				})
			} else if (task && userId) {
				const now = BigInt(Date.now())
				taskUserSettingsCollection.insert({
					id: crypto.randomUUID(),
					task_id: taskId,
					user_id: userId,
					organization_id: task.organization_id,
					working_directory: defaultWorkingDirectory,
					host_id: null,
					workspace_base_directory: null,
					workspace_materialized_at: null,
					auto_advance_questions_to_research: task.auto_advance_questions_to_research,
					auto_advance_research_to_design: task.auto_advance_research_to_design,
					auto_advance_plan_to_worktree: task.auto_advance_plan_to_worktree,
					auto_advance_worktree_to_implementation: task.auto_advance_worktree_to_implementation,
					auto_advance_implementation_to_pr: task.auto_advance_implementation_to_pr,
					created_at: now,
					updated_at: now,
				})
			}
		},
		mutationFn: async ({ taskId, defaultWorkingDirectory }) => {
			const response = await api.tasks.update({ taskId, defaultWorkingDirectory })
			if (isOwner) {
				await readConfirmTx().tasks(response.transactionId)
			} else {
				await readConfirmTx().taskUserSettings(response.transactionId)
			}
			return response
		},
	})

	// Create optimistic update action
	const updateAutoAdvance = createOptimisticAction<{
		taskId: string
		autoAdvanceQuestionsToResearch?: boolean
		autoAdvanceResearchToDesign?: boolean
		autoAdvancePlanToWorktree?: boolean
		autoAdvanceWorktreeToImplementation?: boolean
		autoAdvanceImplementationToPr?: boolean
	}>({
		onMutate: ({
			taskId,
			autoAdvanceQuestionsToResearch,
			autoAdvanceResearchToDesign,
			autoAdvancePlanToWorktree,
			autoAdvanceWorktreeToImplementation,
			autoAdvanceImplementationToPr,
		}) => {
			if (isOwner) {
				// Owner: patch tasksCollection
				if (autoAdvanceQuestionsToResearch !== undefined) {
					tasksCollection.update(taskId, (draft) => {
						draft.auto_advance_questions_to_research = autoAdvanceQuestionsToResearch
					})
				}
				if (autoAdvanceResearchToDesign !== undefined) {
					tasksCollection.update(taskId, (draft) => {
						draft.auto_advance_research_to_design = autoAdvanceResearchToDesign
					})
				}
				if (autoAdvancePlanToWorktree !== undefined) {
					tasksCollection.update(taskId, (draft) => {
						draft.auto_advance_plan_to_worktree = autoAdvancePlanToWorktree
					})
				}
				if (autoAdvanceWorktreeToImplementation !== undefined) {
					tasksCollection.update(taskId, (draft) => {
						draft.auto_advance_worktree_to_implementation = autoAdvanceWorktreeToImplementation
					})
				}
				if (autoAdvanceImplementationToPr !== undefined) {
					tasksCollection.update(taskId, (draft) => {
						draft.auto_advance_implementation_to_pr = autoAdvanceImplementationToPr
					})
				}
			} else if (userSettings) {
				// Non-owner with existing settings row: patch taskUserSettingsCollection
				if (autoAdvanceQuestionsToResearch !== undefined) {
					taskUserSettingsCollection.update(userSettings.id, (draft) => {
						draft.auto_advance_questions_to_research = autoAdvanceQuestionsToResearch
					})
				}
				if (autoAdvanceResearchToDesign !== undefined) {
					taskUserSettingsCollection.update(userSettings.id, (draft) => {
						draft.auto_advance_research_to_design = autoAdvanceResearchToDesign
					})
				}
				if (autoAdvancePlanToWorktree !== undefined) {
					taskUserSettingsCollection.update(userSettings.id, (draft) => {
						draft.auto_advance_plan_to_worktree = autoAdvancePlanToWorktree
					})
				}
				if (autoAdvanceWorktreeToImplementation !== undefined) {
					taskUserSettingsCollection.update(userSettings.id, (draft) => {
						draft.auto_advance_worktree_to_implementation = autoAdvanceWorktreeToImplementation
					})
				}
				if (autoAdvanceImplementationToPr !== undefined) {
					taskUserSettingsCollection.update(userSettings.id, (draft) => {
						draft.auto_advance_implementation_to_pr = autoAdvanceImplementationToPr
					})
				}
			} else if (task && userId) {
				// Non-owner without existing row: optimistic insert so the transaction
				// registers a mutation and commit() proceeds to call mutationFn
				const now = BigInt(Date.now())
				taskUserSettingsCollection.insert({
					id: crypto.randomUUID(),
					task_id: taskId,
					user_id: userId,
					organization_id: task.organization_id,
					working_directory: null, // null means "no per-user preference"; readers fall through to settingsStore.defaultDirectory
					auto_advance_questions_to_research:
						autoAdvanceQuestionsToResearch ?? task.auto_advance_questions_to_research,
					auto_advance_research_to_design:
						autoAdvanceResearchToDesign ?? task.auto_advance_research_to_design,
					auto_advance_plan_to_worktree: autoAdvancePlanToWorktree ?? task.auto_advance_plan_to_worktree,
					auto_advance_worktree_to_implementation:
						autoAdvanceWorktreeToImplementation ?? task.auto_advance_worktree_to_implementation,
					auto_advance_implementation_to_pr:
						autoAdvanceImplementationToPr ?? task.auto_advance_implementation_to_pr,
					host_id: null,
					workspace_base_directory: null,
					workspace_materialized_at: null,
					created_at: now,
					updated_at: now,
				})
			}
		},
		mutationFn: async ({
			taskId,
			autoAdvanceQuestionsToResearch,
			autoAdvanceResearchToDesign,
			autoAdvancePlanToWorktree,
			autoAdvanceWorktreeToImplementation,
			autoAdvanceImplementationToPr,
		}) => {
			const response = await api.tasks.update({
				taskId,
				autoAdvanceQuestionsToResearch,
				autoAdvanceResearchToDesign,
				autoAdvancePlanToWorktree,
				autoAdvanceWorktreeToImplementation,
				autoAdvanceImplementationToPr,
			})
			// Await sync on the appropriate collection
			if (isOwner) {
				// Use the dual-path confirmTx for tasks
				await readConfirmTx().tasks(response.transactionId)
			} else {
				// Use the dual-path confirmTx for taskUserSettings
				await readConfirmTx().taskUserSettings(response.transactionId)
			}
			return response
		},
	})

	// Slack mute is an owner-only, task-level setting. Patch the task row optimistically and persist via
	// tasks.update (the same path the owner uses for auto-advance), then await the tasks-collection sync.
	const updateSlackNotificationsMuted = createOptimisticAction<{
		taskId: string
		slackNotificationsMuted: boolean
	}>({
		onMutate: ({ taskId, slackNotificationsMuted }) => {
			tasksCollection.update(taskId, (draft) => {
				draft.slack_notifications_muted = slackNotificationsMuted
			})
		},
		mutationFn: async ({ taskId, slackNotificationsMuted }) => {
			const response = await api.tasks.update({ taskId, slackNotificationsMuted })
			await readConfirmTx().tasks(response.transactionId)
			return response
		},
	})

	return { updateAutoAdvance, updateDefaultWorkingDirectory, updateSlackNotificationsMuted }
}
