import type { CreatedWithExperimentFlags } from '@humanlayer/riptide-api-contract/api/tasks/experiment-flags'
import { LaunchableCodingAgentZodSchema } from '@humanlayer/schemas/coding-agent'
import { SelectableModelProviderZodSchema } from '@humanlayer/schemas/model-provider'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import z from 'zod/v4'

import type { IssueSource, Workflow, WorkspaceTiming } from '@/components/new-task-form-v2/sections/shared'
import { parseLinearIssueInput } from '@/lib/linear-issue-input'

import { NewTaskFormV2Wired as NewTaskFormV2WiredUi } from './NewTaskFormV2.ui'

// Re-export types for external consumers
export type { IssueSource, Workflow, WorkspaceTiming }

// Type for existing task draft data from useLiveQuery
export type ExistingTaskDraft = {
	id: string
	name: string
	slug: string | null
	default_working_directory: string | null
	ticket_id: string | null
	ticket_description: string | null
	ticket_provider: string | null
	github_connection_id: string | null
	ticket_repository_id: string | null
	ticket_repository_full_name: string | null
	is_draft: boolean
}

const ISSUE_SOURCE_LABEL = {
	inline: 'Inline',
	linear: 'Linear',
	jira: 'Jira',
	github: 'GitHub',
} as const

// Shared by the desktop and mobile task forms.
// eslint-disable-next-line react-refresh/only-export-components, react-doctor/only-export-components
export const NewTaskFormV2Schema = z
	.object({
		name: z.string().min(1, 'Name is required'),
		slug: z.string(),
		directory: z.string().min(1, 'Directory is required'),
		issueSource: z.enum(['inline', 'linear', 'jira', 'github']),
		workflow: z.enum(['rpi', 'outline_only', 'prd_tdd', 'oneshot', 'freeform']),
		workspaceTiming: z.enum(['now', 'later', 'never']),
		ticketDescription: z.string(),
		ticketId: z.string(),
		codingAgent: LaunchableCodingAgentZodSchema,
		provider: SelectableModelProviderZodSchema,
		model: z.string(),
		effort: z.string().optional(),
		fastMode: z.boolean().optional(),
	})
	.superRefine((data, ctx) => {
		if (data.issueSource === 'inline') return

		// The API rejects a provider-backed create without a ticket ID, so block it here where the
		// message can point at the field instead of failing the whole submit.
		if (!data.ticketId.trim()) {
			ctx.addIssue({
				code: 'custom',
				path: ['ticketId'],
				message: `${ISSUE_SOURCE_LABEL[data.issueSource]} ticket is required`,
			})
			return
		}

		if (data.issueSource !== 'linear') return

		const parsed = parseLinearIssueInput(data.ticketId)
		if (!parsed.ok) {
			ctx.addIssue({ code: 'custom', path: ['ticketId'], message: parsed.message })
		}
	})
	.transform((data) => {
		if (data.issueSource !== 'linear' || !data.ticketId.trim()) return data

		const parsed = parseLinearIssueInput(data.ticketId)
		if (!parsed.ok) return data

		return { ...data, ticketId: parsed.issueId }
	})

export type NewTaskFormV2Input = z.infer<typeof NewTaskFormV2Schema>

// --- Props ---
export interface NewTaskFormV2WiredProps {
	initialName?: string
	initialSlug?: string
	initialWorkflow?: Workflow
	draftId?: string
	existingDraft?: ExistingTaskDraft
	createdWithExperimentFlags?: CreatedWithExperimentFlags
}

// The component is NewTaskFormV2.ui.ts; this file hosts it in the React tree.
export function NewTaskFormV2Wired(props: NewTaskFormV2WiredProps) {
	return <Island component={NewTaskFormV2WiredUi} props={props} islandKey="new-task-form-v2" />
}
