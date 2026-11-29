import type { CodingAgent } from '@humanlayer/schemas/coding-agent'
import type { PermissionsMode } from '@humanlayer/ui/constants/permission-modes'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { ModelType } from '@/hooks/stores/settingsStore'

import { DraftLauncher as DraftLauncherUi } from './DraftLauncher.ui'

// Type for existing draft data from the database
export type ExistingDraft = {
	id: string
	task_id: string | null
	title: string | null
	prompt: string | null
	working_directory: string | null
	host_id: string | null
	model: string | null
	provider: string | null
	permissions_mode: string | null
	coding_agent: CodingAgent | null
}

export interface DraftLauncherPageContentProps {
	existingDraft: ExistingDraft | null
	draftId: string | undefined
	taskId: string | undefined
	// New optional pre-population fields
	initialPrompt?: string
	/** Slash command to pre-fill as a mention badge (e.g. '/rpi:create-plan') */
	initialSlashCommand?: string
	initialTitle?: string
	initialWorkingDirectory?: string
	initialPermissionsMode?: PermissionsMode
	initialModel?: ModelType
	initialUpdateTaskDir?: boolean
	diffCommentDeliveryMode?: 'send' | 'send-and-resolve'
	diffCommentRootIds?: readonly string[]
}

// The form's state is initialized from props; the route remounts it with a key when they change.
export function DraftLauncher(props: DraftLauncherPageContentProps) {
	return <Island component={DraftLauncherUi} props={props} />
}
