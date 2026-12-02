import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import { ArrowRight, ChevronDown, ChevronRight } from 'lucide'
import { uuidv7 } from 'uuidv7'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import {
	existingSessionForNextStepStream,
	siblingSessionIdOf,
} from '@/hooks/live-queries/useExistingSessionForNextStep.ui'
import type { HostView } from '@/minimalist/lib/data.ui'
import { launchInTask } from '@/minimalist/lib/launch'
import { sessionSettings } from '@/minimalist/lib/models'
import { parseNextStep } from '@/minimalist/lib/next-step'
import { phaseOf } from '@/minimalist/lib/phases'
import { ActionState, canRunAction, idleAction, settledAction, startedAction } from '@/minimalist/lib/use-action.ui'
import { bigintToNumber } from '@/utils/session-transforms'

const START_FAILURE = 'Could not start the next session. Check that the host is online and try again.'

type TaskPick = Pick<Task, 'id' | 'workspace_id'>

type ExistingSessions = Stream.Success<ReturnType<typeof existingSessionForNextStepStream>>

const hiddenKey = (sessionId: string) => `hl-min-next-step-hidden-${sessionId}`

// `useLocalStorage(key, false)`: the value is JSON, and a window `storage` event tells every reader of the key.
const readHidden = (sessionId: string): boolean => {
	try {
		const raw = window.localStorage.getItem(hiddenKey(sessionId))
		return raw ? Boolean(JSON.parse(raw)) : false
	} catch {
		return false
	}
}

const writeHidden = (sessionId: string, hidden: boolean) => {
	const key = hiddenKey(sessionId)
	const stringified = JSON.stringify(hidden)
	window.localStorage.setItem(key, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key, newValue: stringified }))
}

// `useLocalStorage`'s read of the key now and on every `storage` event. It first writes the default for a key nothing
// stored yet, as the hook did on mount.
const hiddenStream = (sessionId: string): Stream.Stream<boolean> =>
	Stream.suspend(() => {
		if (window.localStorage.getItem(hiddenKey(sessionId)) === null) {
			writeHidden(sessionId, false)
		}
		return storeStream({
			subscribe: (changed) => {
				window.addEventListener('storage', changed)
				return () => window.removeEventListener('storage', changed)
			},
			read: () => readHidden(sessionId),
		})
	})

// ⇧⌘⏎ / ⇧Ctrl⏎ anywhere on the window, unless something already took the key.
const shortcutStream: Stream.Stream<void> = Stream.callback<void>((queue) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const onKey = (event: KeyboardEvent) => {
				if (
					event.key !== 'Enter' ||
					!event.shiftKey ||
					!(event.metaKey || event.ctrlKey) ||
					event.defaultPrevented
				) {
					return
				}
				event.preventDefault()
				Queue.offerUnsafe(queue, undefined)
			}
			window.addEventListener('keydown', onKey)
			return onKey
		}),
		(onKey) => Effect.sync(() => window.removeEventListener('keydown', onKey)),
	),
)

export const NextStepCardProps = Schema.Struct({
	session: opaque<Session>(),
	task: opaque<TaskPick>(),
	host: Schema.NullOr(opaque<HostView>()),
})
export type NextStepCardProps = typeof NextStepCardProps.Type

// The parent shows this as a toast.
export const NextStepCardEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const NextStepCardModel = Schema.Struct({
	sessions: opaque<ExistingSessions>(),
	hidden: Schema.Boolean,
	action: ActionState,
})

export const NextStepCardMessage = UiSchema.TaggedEnum({
	ChangedSessions: { read: opaque<ExistingSessions>() },
	ChangedHidden: { hidden: Schema.Boolean },
	ClickedContinue: {},
	PressedShortcut: {},
	ClickedShow: {},
	ClickedHide: {},
	SucceededStartSession: { sessionId: Schema.String },
	FailedStartSession: {},
})

export const StoreHidden = Command.make(
	'app/minimalist/StoreNextStepHidden',
	{ args: { sessionId: Schema.String, hidden: Schema.Boolean } },
	({ sessionId, hidden }) =>
		Effect.sync(() => {
			writeHidden(sessionId, hidden)
			return Component.noop
		}),
)

// Starts the next session in the task, with ids made when it runs.
const StartNextSession = Command.make(
	'app/minimalist/StartNextSession',
	{
		args: {
			session: opaque<Session>(),
			task: opaque<TaskPick>(),
			prompt: Schema.String,
			workingDirectory: Schema.NullOr(Schema.String),
		},
	},
	({ session, task, prompt, workingDirectory }) =>
		Effect.suspend(() => {
			const sessionId = uuidv7()
			return Effect.tryPromise(() =>
				launchInTask(readApi().client, task, {
					sessionId,
					eventId: uuidv7(),
					text: prompt,
					hostId: session.host_id,
					workingDirectory: workingDirectory ?? session.working_directory,
					settings: sessionSettings(session),
				}),
			).pipe(
				Effect.match({
					onSuccess: () => NextStepCardMessage.SucceededStartSession({ sessionId }),
					onFailure: () => NextStepCardMessage.FailedStartSession(),
				}),
			)
		}),
)

const OpenSession = Command.make(
	'app/minimalist/OpenNextSession',
	{ args: { taskId: Schema.String, sessionId: Schema.String } },
	({ taskId, sessionId }) =>
		navigate({ to: '/tasks/$taskId', params: { taskId }, search: { session: sessionId } }).pipe(
			Effect.as(Component.noop),
		),
)

type CardModel = typeof NextStepCardModel.Type
type CardMessage = typeof NextStepCardMessage.Type
type CardEvents = typeof NextStepCardEvents.Type
type CardUpdate = Component.Update<CardModel, CardMessage, CardEvents, NextStepCardProps>

// A continue click or the shortcut: open the session that already started, else start one.
const proceed = ($: CardUpdate) => {
	const step = parseNextStep($.props.session.next_step_suggestions)
	if (!step || !canRunAction($.model.action)) {
		return $.model
	}
	const { session, task, host } = $.props
	const siblingSessionId = siblingSessionIdOf($.model.sessions.data, step.targetLabel)
	if (siblingSessionId !== null) {
		return $.run(OpenSession.make({ taskId: task.id, sessionId: siblingSessionId }))
	}
	if (!(host?.online ?? false)) {
		return $.model
	}
	return $.evolve({ action: startedAction }).run(
		StartNextSession.make({
			session,
			task,
			prompt: step.prompt,
			workingDirectory: step.suggestedDirectory,
		}),
	)
}

// The sentence under the action: the session that already started, the new one this starts, or why it cannot.
const describeStep = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly existing: boolean
		readonly hostOnline: boolean
		readonly phase: string | null
		readonly command: string | null
	},
) => {
	if (input.existing) {
		return `The ${input.phase?.toLowerCase() ?? 'next'} session already started.`
	}
	if (!input.hostOnline) {
		return 'The host is offline. Start its daemon to continue.'
	}
	return [
		'Starts a new session in this task',
		input.command ? ' with ' : null,
		input.command ? h.code.children(input.command) : null,
		'.',
	]
}

/**
 * The end of a phase: what the agent suggests next, and one button to start it as a new session in the same task.
 * Hiding it folds it into a thin row for that session, which stays folded until opened again; ⇧⌘⏎ still works while it
 * is folded.
 *   NextStepCard(h, { props: { session, task, host }, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const NextStepCard = Html.component({
	name: 'NextStepCard',
	props: NextStepCardProps,
	model: NextStepCardModel,
	message: NextStepCardMessage,
	events: NextStepCardEvents,
}).make({
	init: ({ props }) => ({
		sessions: noLiveQueryRead(),
		hidden: readHidden(props.session.id),
		action: idleAction,
	}),
	update: {
		ChangedSessions: ($, { read }) => $.evolve({ sessions: read }),
		ChangedHidden: ($, { hidden }) => $.evolve({ hidden }),
		ClickedContinue: ($) => proceed($),
		PressedShortcut: ($) => proceed($),
		ClickedShow: ($) =>
			$.evolve({ hidden: false }).run(StoreHidden.make({ sessionId: $.props.session.id, hidden: false })),
		ClickedHide: ($) =>
			$.evolve({ hidden: true }).run(StoreHidden.make({ sessionId: $.props.session.id, hidden: true })),
		SucceededStartSession: ($, { sessionId }) =>
			$.evolve({ action: settledAction('toast', true, START_FAILURE) }).run(
				OpenSession.make({ taskId: $.props.task.id, sessionId }),
			),
		FailedStartSession: ($) =>
			$.evolve({ action: settledAction('toast', false, START_FAILURE) }).emit(
				NextStepCardEvents.RequestedToast({ text: START_FAILURE }),
			),
	},
	subscriptions: ({ props }) => {
		const step = parseNextStep(props.session.next_step_suggestions)
		return [
			Subscription.make('hidden', [props.session.id], ([sessionId]) =>
				hiddenStream(sessionId).pipe(Stream.map((hidden) => NextStepCardMessage.ChangedHidden({ hidden }))),
			),
			Subscription.make('shortcut', shortcutStream.pipe(Stream.map(() => NextStepCardMessage.PressedShortcut()))),
			Subscription.make(
				'existing-session',
				[
					props.task.id,
					step?.targetLabel ?? null,
					bigintToNumber(props.session.created_at) ?? null,
					props.session.id,
				],
				([taskId, targetLabel, cutoffMs, excludeSessionId]) =>
					existingSessionForNextStepStream({ taskId, targetLabel, cutoffMs, excludeSessionId }).pipe(
						Stream.map((read) => NextStepCardMessage.ChangedSessions({ read })),
					),
			),
		]
	},
	view: (h, model) => {
		const { session, host } = h.props
		const step = parseNextStep(session.next_step_suggestions)
		if (!step) {
			return h.text('')
		}
		const siblingSessionId = siblingSessionIdOf(model.sessions.data, step.targetLabel)
		const hostOnline = host?.online ?? false
		const existing = siblingSessionId !== null
		const phase = step.targetLabel ? phaseOf({ labels: [{ name: step.targetLabel }] }) : null
		if (model.hidden) {
			return h.button
				.attrs({ type: 'button', 'aria-label': `Show next step: ${step.action}` })
				.class('next-row')
				.on('click', NextStepCardMessage.ClickedShow())
				.children(
					h.span.class('k').children('Next step'),
					h.span.class('t').children(step.action),
					Icon(h, 'ChevronRight', ChevronRight, { class: 'i sm' }),
				)
		}
		return h.div
			.class('next-card')
			.attrs({ role: 'group', 'aria-label': 'Next step' })
			.children(
				h.div
					.class('body')
					.children(
						h.div.class('k').children('Next'),
						h.div.class('t').children(step.action),
						h.div
							.class('d')
							.children(describeStep(h, { existing, hostOnline, phase, command: step.command })),
					),
				h.button
					.attrs({ type: 'button' })
					.class('btn primary')
					.disabled(model.action.pending || (!existing && !hostOnline))
					.on('click', NextStepCardMessage.ClickedContinue())
					.children(
						existing ? `Open ${phase ?? 'session'}` : 'Continue',
						h.span.class('kbd inv').children('⇧⌘⏎'),
						Icon(h, 'ArrowRight', ArrowRight, { class: 'i sm' }),
					),
				h.button
					.attrs({ type: 'button', 'aria-label': 'Hide next step', title: 'Hide next step' })
					.class('iconbtn next-hide')
					.on('click', NextStepCardMessage.ClickedHide())
					.children(Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' })),
			)
	},
})
