import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { TaskWorkspaceSetupForHost } from '@humanlayer/db/tables/task-workspace-setup-for-host'
import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import { WorkspaceSetupCard } from '../WorkspaceSetupCard.ui'
import { WorkspaceSetupStrip } from '../WorkspaceSetupStrip.ui'

const PairMessage = UiSchema.TaggedEnum({ Clicked: {} })

export const WorkspaceSetupPairDemo = Html.component({
	name: 'WorkspaceSetupPairDemo',
	props: Schema.Struct({
		kind: Schema.Literals(['card', 'strip', 'stripEmbedded']),
		row: opaque<TaskWorkspaceSetupForHost>(),
		workspaceSpec: opaque<WorkspaceSpec | null>(),
		hasSession: Schema.Boolean,
		setupBlocksFirstSession: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: PairMessage,
}).make({
	init: () => ({}),
	update: { Clicked: ($) => $.model },
	view: (h) => {
		const { kind, row, workspaceSpec, hasSession, setupBlocksFirstSession } = h.props
		if (kind === 'card') {
			return WorkspaceSetupCard(h, {
				row,
				hostName: "Kyle's Mac",
				workspaceSpec,
				hasSession,
				setupBlocksFirstSession,
				onRetry: PairMessage.Clicked(),
				onSkip: PairMessage.Clicked(),
				onDiagnose: PairMessage.Clicked(),
				onChangeRepositoryDirectory: PairMessage.Clicked(),
			})
		}
		return WorkspaceSetupStrip(h, {
			row,
			elapsedMs: 222_000,
			onViewWorkspace: PairMessage.Clicked(),
			embedded: kind === 'stripEmbedded',
		})
	},
})
