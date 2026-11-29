import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import type { TaskWorkspaceSetupView } from '@/hooks/live-queries/useTaskWorkspaceSetup'
import { UiProvider } from '@/minimalist/lib/ui-state.ui'

import { ArtifactRowMenu, SessionRowDialog, SessionRowMenu } from '../TaskNavMenus.ui'
import { TaskWorkspaceSetup } from '../TaskWorkspaceSetup.ui'
import { ThreadActions } from '../ThreadActions.ui'

const ANCHOR = 'row-anchor'

// A row's button and its open menu, as the task list draws them. React's story closes nothing either, so the events end here.
const SessionMenuMessage = UiSchema.TaggedEnum({ RequestedCloseMenu: {}, RequestedDialog: {} })

export const SessionRowMenuDemo = Html.component({
	name: 'SessionRowMenuDemo',
	props: Schema.Struct({ session: opaque<Session>(), selected: Schema.Boolean }),
	model: Schema.Struct({}),
	message: SessionMenuMessage,
}).make({
	init: () => ({}),
	update: { RequestedCloseMenu: ($) => $.model, RequestedDialog: ($) => $.model },
	view: (h) =>
		h.div.children(
			h.button.attrs({ type: 'button', id: ANCHOR }).class('btn').children('A session row'),
			SessionRowMenu(h, {
				props: { anchorId: ANCHOR, session: h.props.session, selected: h.props.selected },
				onEmit: {
					RequestedClose: () => SessionMenuMessage.RequestedCloseMenu(),
					RequestedDialog: () => SessionMenuMessage.RequestedDialog(),
				},
			}),
		),
})

const ArtifactMenuMessage = UiSchema.TaggedEnum({ RequestedCloseMenu: {} })

export const ArtifactRowMenuDemo = Html.component({
	name: 'ArtifactRowMenuDemo',
	props: Schema.Struct({ artifact: opaque<TaskArtifact>() }),
	model: Schema.Struct({}),
	message: ArtifactMenuMessage,
}).make({
	init: () => ({}),
	update: { RequestedCloseMenu: ($) => $.model },
	view: (h) =>
		h.div.children(
			h.button.attrs({ type: 'button', id: ANCHOR }).class('btn').children('An artifact row'),
			ArtifactRowMenu(h, {
				props: { anchorId: ANCHOR, artifact: h.props.artifact },
				onEmit: { RequestedClose: () => ArtifactMenuMessage.RequestedCloseMenu() },
			}),
		),
})

const DialogMessage = UiSchema.TaggedEnum({ RequestedCloseDialog: {}, RequestedToastDialog: { text: Schema.String } })

export const SessionRowDialogDemo = Html.component({
	name: 'SessionRowDialogDemo',
	props: Schema.Struct({ dialog: Schema.Literals(['rename', 'share']), session: opaque<Session>() }),
	model: Schema.Struct({}),
	message: DialogMessage,
}).make({
	init: () => ({}),
	update: { RequestedCloseDialog: ($) => $.model, RequestedToastDialog: ($) => $.model },
	view: (h) =>
		SessionRowDialog(h, {
			dialog: h.props.dialog,
			session: h.props.session,
			onClose: DialogMessage.RequestedCloseDialog(),
			onToast: (text) => DialogMessage.RequestedToastDialog({ text }),
		}),
})

export const ThreadActionsDemo = Html.component({
	name: 'ThreadActionsDemo',
	props: Schema.Struct({ session: opaque<Session>() }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () => h.div.class('titlebar').children(ThreadActions(h, { props: { session: h.props.session } })),
		}),
})

export const TaskWorkspaceSetupDemo = Html.component({
	name: 'TaskWorkspaceSetupDemo',
	props: Schema.Struct({
		task: opaque<Task>(),
		setup: opaque<TaskWorkspaceSetupView>(),
		waitingForWorkspace: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () =>
				h.div.children(
					...TaskWorkspaceSetup(h, {
						task: h.props.task,
						setup: h.props.setup,
						waitingForWorkspace: h.props.waitingForWorkspace,
					}),
				),
		}),
})
