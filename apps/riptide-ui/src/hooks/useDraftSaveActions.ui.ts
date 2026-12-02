import type { AnyRouter } from '@tanstack/react-router'
import { Effect } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import type { createTaskActions } from '@/actions/tasks'
import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { parseLinearIssueInput } from '@/lib/linear-issue-input'
import { generateTaskSlug } from '@/lib/task-slug'

function getDraftTicketId(values: NewTaskFormV2Input): string | undefined {
	if (values.issueSource !== 'linear') return values.ticketId || undefined

	const parsed = parseLinearIssueInput(values.ticketId ?? '')
	return parsed.ok ? parsed.issueId : values.ticketId || undefined
}

function getDraftTicketProvider(values: NewTaskFormV2Input): 'linear' | 'jira' | 'github' | undefined {
	if (values.issueSource === 'linear') return 'linear'
	if (values.issueSource === 'jira') return 'jira'
	if (values.issueSource === 'github') return 'github'
	return undefined
}

export interface SaveDraftParams {
	draftId: string | undefined
	displaySlug: string
	taskActions: ReturnType<typeof createTaskActions>
	userId: string | null | undefined
	dbOrganizationId: string | null | undefined
	githubRepository: {
		readonly connectionId: string
		readonly repositoryId: string
		readonly fullName: string
	} | null
}

export type DraftSaveAction = 'auto-save' | 'prompt' | 'none'

export function draftSaveActionFor(values: NewTaskFormV2Input, draftId: string | undefined): DraftSaveAction {
	const hasName = values.name.trim() !== ''
	const hasTicketDescription = values.ticketDescription?.trim() !== ''
	const hasTicketId = values.ticketId?.trim() !== ''

	const hasContent = hasName || hasTicketDescription || hasTicketId

	if (draftId && hasContent) {
		return 'auto-save'
	}

	if (hasContent) {
		return 'prompt'
	}

	return 'none'
}

export function saveDraft({
	values,
	draftId,
	displaySlug,
	taskActions,
	userId,
	dbOrganizationId,
	githubRepository,
}: SaveDraftParams & { values: NewTaskFormV2Input }): void {
	const slug = displaySlug || generateTaskSlug(values.name)
	const ticketId = getDraftTicketId(values)
	const ticketProvider = getDraftTicketProvider(values)
	const githubRepositoryIdentity =
		values.issueSource === 'github' && githubRepository
			? {
					githubConnectionId: githubRepository.connectionId,
					ticketRepositoryId: githubRepository.repositoryId,
					ticketRepositoryFullName: githubRepository.fullName,
				}
			: { githubConnectionId: null, ticketRepositoryId: null, ticketRepositoryFullName: null }

	if (draftId) {
		taskActions.updateTaskDraft({
			taskId: draftId,
			name: values.name,
			slug: slug || undefined,
			defaultWorkingDirectory: values.directory || undefined,
			ticketId,
			ticketDescription: values.ticketDescription || undefined,
			ticketProvider,
			...githubRepositoryIdentity,
		})
		toast.success('Task draft saved')
	} else {
		const newDraftId = uuidv7()
		taskActions.createTaskDraft({
			id: newDraftId,
			userId: userId ?? '',
			dbOrganizationId: dbOrganizationId ?? '',
			name: values.name || 'Untitled Draft',
			slug: slug || undefined,
			defaultWorkingDirectory: values.directory || undefined,
			ticketId,
			ticketDescription: values.ticketDescription || undefined,
			ticketProvider,
			...githubRepositoryIdentity,
		})
		toast.success('Task draft saved')
	}
}

// `useDraftSaveActions` as plain functions over the form's values (what `form.getValues()` returned) and Commands.
// `draftSaveActionFor` and `saveDraft` above are the decision and the save.

// `shouldPromptToSaveDraft()`: call it in `update` with the current values.
export const shouldPromptToSaveDraft = (values: NewTaskFormV2Input, draftId: string | undefined): DraftSaveAction =>
	draftSaveActionFor(values, draftId)

// `handleSaveDraft()`: a Command body. Creates the draft or updates `draftId`, then toasts, as the hook did.
export const saveDraftEffect = (
	input: SaveDraftParams & { readonly values: NewTaskFormV2Input },
): Effect.Effect<void> => Effect.sync(() => saveDraft(input))

// `handleDiscardDraft()`: a Command body that navigates back without saving.
export const discardDraftEffect = (router: AnyRouter): Effect.Effect<void> =>
	Effect.sync(() => {
		router.history.back()
	})
