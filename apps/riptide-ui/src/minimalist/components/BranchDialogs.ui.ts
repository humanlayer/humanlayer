import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { uuidv7 } from 'uuidv7'

import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { readRouter } from '@/effect-ui/router.ui'
import { handoffTitle } from '@/lib/harness-handoff'
import { AGENT_NAMES, AGENT_PROVIDERS, effortFor, type ModelOption } from '@/minimalist/lib/models'
import { sessionName } from '@/minimalist/lib/session-name'
import {
	ActionState,
	canRunAction,
	idleAction,
	RunAction,
	settledAction,
	startedAction,
} from '@/minimalist/lib/use-action.ui'

import { Dialog } from './Dialog.ui'
import { TextDialog } from './TextDialog.ui'

const HANDOFF_FAILURE = 'Could not hand off the session. It is unchanged. Try again.'

// Fork and hand-off both start a new session from this one's conversation, then open it once it syncs.

// Opens a session the server just created, once sync has it, so the thread never flashes "doesn't exist".
const openNewSession = async (result: { transactionId: string; session: { id: string } }) => {
	const syncInternal = readBridge(SyncInternalBridge)
	if (!syncInternal) {
		throw new Error('useSyncInternal must be used within a SyncProvider')
	}
	await syncInternal.confirmTx.sessions(result.transactionId)
	await readRouter().navigate({ to: '/sessions/$sessionId', params: { sessionId: result.session.id } })
}

const forkSession = async (session: Session, from: { readonly id: string; readonly text: string }, text: string) => {
	const codingAgent = session.coding_agent
	if (codingAgent !== 'claude' && codingAgent !== 'codelayer' && codingAgent !== 'fold') {
		throw new Error('Unsupported fork')
	}
	await openNewSession(
		await readApi().client.sessions.v2.fork({
			id: uuidv7(),
			eventId: uuidv7(),
			codingAgent,
			sourceSessionId: session.id,
			forkAtEventId: from.id,
			text,
			title: null,
			archiveSource: false,
		}),
	)
}

const handoffSession = async (session: Session, model: ModelOption, includeToolCalls: boolean) => {
	const agent = AGENT_NAMES[model.agent]
	await openNewSession(
		await readApi().client.sessions.handoff({
			id: uuidv7(),
			eventId: uuidv7(),
			sourceSessionId: session.id,
			codingAgent: model.agent,
			provider: AGENT_PROVIDERS[model.agent],
			model: model.value,
			effort: effortFor(model, session.effort ?? null),
			includeToolCalls,
			title: handoffTitle(sessionName(session, ''), agent),
		}),
	)
}

export const ForkDialogProps = Schema.Struct({
	session: opaque<Session>(),
	from: Schema.Struct({ id: Schema.String, text: Schema.String }),
})

export const ForkDialogMessage = UiSchema.TaggedEnum({ RequestedCloseTextDialog: {} })

// The parent stops drawing the dialog when it hears this: after a save, the Cancel button and Escape.
export const ForkDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

/**
 * Rewrites one of your messages and starts a new session from there; both keep the same files.
 * Draw it only while it is open: `ForkDialog(h, { props: { session, from }, onEmit: { RequestedClose: () => ... } })`.
 */
export const ForkDialog = Html.component({
	name: 'ForkDialog',
	props: ForkDialogProps,
	model: Schema.Struct({}),
	message: ForkDialogMessage,
	events: ForkDialogEvents,
}).make({
	init: () => ({}),
	update: {
		RequestedCloseTextDialog: ($) => $.emit(ForkDialogEvents.RequestedClose()),
	},
	view: (h) => {
		const { session, from } = h.props
		return TextDialog(h, {
			props: {
				title: 'Fork session',
				description:
					'Start a new session with the earlier messages and this replacement prompt. Both sessions use the same files.',
				initialValue: from.text,
				submitLabel: 'Fork session',
				multiline: true,
				onSave: (text) => forkSession(session, from, text),
			},
			onEmit: { RequestedClose: () => ForkDialogMessage.RequestedCloseTextDialog() },
		})
	},
})

export const HandoffDialogProps = Schema.Struct({
	session: opaque<Session>(),
	model: opaque<ModelOption>(),
})

export const HandoffDialogMessage = UiSchema.TaggedEnum({
	ToggledToolCalls: { checked: Schema.Boolean },
	RequestedCloseDialog: {},
	SubmittedDialog: {},
	SettledHandoff: { ok: Schema.Boolean },
})

export const HandoffDialogEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

/**
 * Moves the conversation to the other agent in a new session of the same task. This one stays as it is.
 * Draw it only while it is open: `HandoffDialog(h, { props: { session, model }, onEmit: { RequestedClose: () => ... } })`.
 */
export const HandoffDialog = Html.component({
	name: 'HandoffDialog',
	props: HandoffDialogProps,
	model: Schema.Struct({ includeToolCalls: Schema.Boolean, action: ActionState }),
	message: HandoffDialogMessage,
	events: HandoffDialogEvents,
}).make({
	init: () => ({ includeToolCalls: true, action: idleAction }),
	update: {
		ToggledToolCalls: ($, { checked }) => $.evolve({ includeToolCalls: checked }),
		RequestedCloseDialog: ($) => $.emit(HandoffDialogEvents.RequestedClose()),
		SubmittedDialog: ($) => {
			if (!canRunAction($.model.action)) {
				return $.model
			}
			const { session, model } = $.props
			const { includeToolCalls } = $.model
			return $.evolve({ action: startedAction }).run(
				RunAction.make({ action: () => handoffSession(session, model, includeToolCalls) }).pipe(
					Command.map((ok) => HandoffDialogMessage.SettledHandoff({ ok })),
				),
			)
		},
		SettledHandoff: ($, { ok }) => $.evolve({ action: settledAction('inline', ok, HANDOFF_FAILURE) }),
	},
	view: (h, { includeToolCalls, action }) => {
		const { model } = h.props
		const agent = AGENT_NAMES[model.agent]
		return Dialog(h, {
			title: `Hand off to ${agent}`,
			description: `${agent} continues on ${model.label} in a new session with the conversation so far and the same files. This session stays as it is.`,
			busy: action.pending,
			error: action.error,
			onClose: HandoffDialogMessage.RequestedCloseDialog(),
			onSubmit: HandoffDialogMessage.SubmittedDialog(),
			children: [
				h.label.class('check-row').children(
					h.input
						.attrs({ type: 'checkbox' })
						.checked(includeToolCalls)
						.disabled(action.pending)
						.on('change', ({ checked }) => HandoffDialogMessage.ToggledToolCalls({ checked })),
					'Include tool calls and results',
				),
				h.div.class('dialog-actions').children(
					h.button
						.attrs({ type: 'button' })
						.class('btn')
						.disabled(action.pending)
						.on('click', HandoffDialogMessage.RequestedCloseDialog())
						.children('Cancel'),
					h.button
						.attrs({ type: 'submit' })
						.class('btn primary')
						.disabled(action.pending)
						.children(action.pending ? 'Handing off…' : 'Hand off'),
				),
			],
		})
	},
})
