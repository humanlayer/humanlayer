import type { CreatedWithExperimentFlags } from '@humanlayer/riptide-api-contract/api/tasks/experiment-flags'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Content } from '@tiptap/core'

import type { LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'

import { LauncherV3RouteWired as LauncherV3RouteWiredUi } from './LauncherV3RouteWired.ui'

export interface LauncherV3RouteInitialValues {
	name?: string
	slug?: string
	prompt?: Content
	model?: string
	permissionsMode?: LauncherV3FormValues['permissionsMode']
	workflow?: LauncherV3FormValues['workflowType']
	showWorkflow?: boolean
	/** URL hint resolved against readable non-archived projects before form mount. */
	projectId?: string
}

export interface LauncherV3RouteWiredProps {
	initial?: LauncherV3RouteInitialValues
	draftId?: string
	existingDraft?: unknown
	createdWithExperimentFlags?: CreatedWithExperimentFlags
}

export function LauncherV3RouteWired({
	initial,
	draftId,
	existingDraft,
	createdWithExperimentFlags,
}: LauncherV3RouteWiredProps) {
	return (
		<Island
			component={LauncherV3RouteWiredUi}
			props={{ initial, draftId, existingDraft, createdWithExperimentFlags }}
			islandKey="launcher-v3-route"
		/>
	)
}
