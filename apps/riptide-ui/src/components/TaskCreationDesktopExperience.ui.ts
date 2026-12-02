import { Html } from '@effect/ui/html'
import type { CreatedWithExperimentFlags } from '@humanlayer/riptide-api-contract/api/tasks/experiment-flags'
import type { ResolvedTaskWorkflowType } from '@humanlayer/schemas/effect/taskconfiguration'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import { LauncherV3RouteWired } from '@/components/launcher-v3/LauncherV3RouteWired.ui'
import type { ExistingTaskDraft } from '@/components/NewTaskFormV2.shared'

const TaskCreationDesktopExperienceProps = Schema.Struct({
	createdWithExperimentFlags: opaque<CreatedWithExperimentFlags>(),
	name: Schema.optional(Schema.String),
	slug: Schema.optional(Schema.String),
	prompt: Schema.optional(Schema.String),
	model: Schema.optional(Schema.String),
	permissionsMode: Schema.optional(Schema.Literals(['default', 'accept_edits', 'auto', 'bypass'])),
	initialWorkflow: Schema.optional(opaque<ResolvedTaskWorkflowType>()),
	showWorkflow: Schema.optional(Schema.Boolean),
	initialProjectId: Schema.optional(Schema.String),
	draftId: Schema.optional(Schema.String),
	existingDraft: Schema.optional(opaque<ExistingTaskDraft>()),
})

/**
 * The desktop new-task page: the Launcher V3 route with the page's query-string values as its first-frame values.
 * Draw it as `TaskCreationDesktopExperience(h, { props: { createdWithExperimentFlags, name?, slug?, prompt?, model?, permissionsMode?, initialWorkflow?, showWorkflow?, initialProjectId?, draftId?, existingDraft? } })`.
 * The route re-keys it to start over, as it re-keyed the React page.
 */
export const TaskCreationDesktopExperience = Html.component({
	name: 'TaskCreationDesktopExperience',
	props: TaskCreationDesktopExperienceProps,
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		LauncherV3RouteWired(h, {
			props: {
				initial: {
					name: h.props.name,
					slug: h.props.slug,
					prompt: h.props.prompt,
					model: h.props.model,
					permissionsMode: h.props.permissionsMode,
					workflow: h.props.initialWorkflow,
					showWorkflow: h.props.showWorkflow,
					projectId: h.props.initialProjectId,
				},
				draftId: h.props.draftId,
				existingDraft: h.props.existingDraft,
				createdWithExperimentFlags: h.props.createdWithExperimentFlags,
			},
		}),
})
