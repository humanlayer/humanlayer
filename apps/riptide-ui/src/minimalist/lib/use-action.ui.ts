import { Command } from '@effect/ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

// `useAction(report)`: run one async action at a time and report a failure. The state is two Model fields, the
// consumer's `update` is the lock, and the failure goes where `report` says.
//
//   model:    { action: ActionState }, started at `idleAction`
//   click:    ClickedSave: ($) => canRunAction($.model.action)
//               ? $.evolve({ action: startedAction }).run(
//                   RunAction.make({ action: () => save() }).pipe(Command.map((ok) => SettledSave({ ok }))))
//               : $.model
//   settled:  SettledSave: ($, { ok }) => $.evolve({ action: settledAction('inline', ok, 'Could not save.') })
//             (for 'toast', also `$.send(UiProvider, UiStateMessage.ShowedToast({ text: 'Could not save.' }))` when
//              `!ok`, and for `await run(...)` follow-up work such as closing a dialog, do it when `ok`)
export const ActionState = Schema.Struct({ pending: Schema.Boolean, error: Schema.NullOr(Schema.String) })
export type ActionState = typeof ActionState.Type

export const idleAction: ActionState = { pending: false, error: null }

export const canRunAction = (state: ActionState): boolean => !state.pending

export const startedAction: ActionState = { pending: true, error: null }

// `toast` shows the failure as a toast; `inline` keeps it in `error` for the caller to show, for dialogs, whose
// backdrop covers the toast and hides it from screen readers.
export const settledAction = (report: 'toast' | 'inline', ok: boolean, failure: string): ActionState => ({
	pending: false,
	error: ok || report === 'toast' ? null : failure,
})

// Whether `report` wants the failure shown as a toast.
export const shouldToastFailure = (report: 'toast' | 'inline', ok: boolean): boolean => !ok && report === 'toast'

// Runs the action; its result is whether it succeeded. Map it with `Command.map` into the consumer's message.
export const RunAction = Command.make(
	'app/minimalist/RunAction',
	{ args: { action: opaque<() => Promise<unknown>>() } },
	({ action }) =>
		Effect.tryPromise(action).pipe(
			Effect.match({
				onSuccess: () => true,
				onFailure: () => false,
			}),
		),
)
