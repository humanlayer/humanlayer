import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { TerminalPanel } from '@/components/Terminal/TerminalPanel.ui'
import { isDesktop } from '@/lib/utils'

// What the React column read from `useSessionDetail()` and the session UI store. Both are React context values with no
// bridge key, so the parent reads them and passes them in: `session.task_id` as `taskId`, `host.isColocated` as
// `isColocated`, `autoAdvance.terminalWorkingDirectory`, and `isTerminalOpen` of the session UI store.
export const WiredSessionMainColumnProps = Schema.Struct({
	sessionId: Schema.String,
	taskId: Schema.optional(Schema.NullOr(Schema.String)),
	canManageSession: Schema.Boolean,
	isColocated: Schema.Boolean,
	terminalWorkingDirectory: Schema.optional(Schema.NullOr(Schema.String)),
	isTerminalOpen: Schema.Boolean,
})

// `setIsTerminalOpen(false)` and `setIsTerminalOpen(true)`: the parent writes the store.
export const WiredSessionMainColumnEvents = UiSchema.TaggedEnum({
	RequestedCloseTerminal: {},
	RequestedOpenTerminal: {},
})

const WiredSessionMainColumnMessage = UiSchema.TaggedEnum({
	RequestedCloseTerminalPanel: {},
	RequestedOpenTerminalPanel: {},
})

// Owns the terminal's layout without reconstructing the conversation and composer: the `children` slot is the parent's.
// Draw it as `WiredSessionMainColumn(h, { props, onEmit: { RequestedCloseTerminal, RequestedOpenTerminal }, slots: { children } })`.
export const WiredSessionMainColumn = Html.component({
	name: 'WiredSessionMainColumn',
	props: WiredSessionMainColumnProps,
	model: Schema.Struct({}),
	message: WiredSessionMainColumnMessage,
	events: WiredSessionMainColumnEvents,
	slots: ['children'],
}).make({
	init: () => ({}),
	update: {
		RequestedCloseTerminalPanel: ($) => $.emit(WiredSessionMainColumnEvents.RequestedCloseTerminal()),
		RequestedOpenTerminalPanel: ($) => $.emit(WiredSessionMainColumnEvents.RequestedOpenTerminal()),
	},
	view: (h) => {
		const { sessionId, taskId, canManageSession, isColocated, terminalWorkingDirectory, isTerminalOpen } = h.props
		const showTaskTerminalPanel = isDesktop() && isColocated && canManageSession && !!terminalWorkingDirectory
		const storageKey = taskId ? `task-${taskId}` : sessionId
		return h.div
			.class(
				showTaskTerminalPanel && !isTerminalOpen
					? 'relative flex h-full min-h-0 flex-col overflow-hidden [contain:layout] pb-0'
					: 'relative flex h-full min-h-0 flex-col overflow-hidden [contain:layout] pb-4',
			)
			.children(
				h.slots.children,
				showTaskTerminalPanel &&
					terminalWorkingDirectory &&
					h.div.class(isTerminalOpen ? 'shrink-0' : 'h-4 shrink-0 overflow-visible').children(
						TerminalPanel(h, {
							props: { storageKey, workingDirectory: terminalWorkingDirectory, isOpen: isTerminalOpen },
							onEmit: {
								RequestedClose: () => WiredSessionMainColumnMessage.RequestedCloseTerminalPanel(),
								RequestedOpen: () => WiredSessionMainColumnMessage.RequestedOpenTerminalPanel(),
							},
						}),
					),
			)
	},
})
