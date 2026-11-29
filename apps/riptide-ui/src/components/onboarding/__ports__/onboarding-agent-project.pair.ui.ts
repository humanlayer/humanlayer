import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { AgentFailure } from '../agent-setup/agent-status'
import { AgentFailureDetails } from '../agent-setup/AgentFailureDetails.ui'
import { OnboardingProjectList } from '../CreateFirstProjectStep.ui'

const DemoMessage = UiSchema.TaggedEnum({ Touched: {} })

export const AgentFailureDemo = Html.component({
	name: 'AgentFailureDemo',
	props: Schema.Struct({
		agent: Schema.Literals(['claude', 'codex']),
		failure: opaque<AgentFailure>(),
		installationSource: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { Touched: ($) => $.model },
	view: (h) =>
		h.div.class('space-y-2 text-sm text-muted-foreground').children(
			AgentFailureDetails(h, {
				agent: h.props.agent,
				failure: h.props.failure,
				localHostId: null,
				installationSource: h.props.installationSource,
				inAppSignInProvider: null,
				onCheck: () => DemoMessage.Touched(),
			}),
		),
})

export const ProjectListDemo = Html.component({
	name: 'ProjectListDemo',
	props: Schema.Struct({ projects: opaque<readonly ProjectV2[]>(), selectedProjectId: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { Touched: ($) => $.model },
	view: (h) =>
		OnboardingProjectList(h, {
			projects: h.props.projects,
			selectedProjectId: h.props.selectedProjectId,
			onSelectProject: () => DemoMessage.Touched(),
			onConfigureProject: () => DemoMessage.Touched(),
			onArchiveProject: () => DemoMessage.Touched(),
		}),
})
