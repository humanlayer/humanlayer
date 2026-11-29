import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	CodeViewStack,
	CodeViewStackEvents,
	CodeViewStackPropsSchema,
} from '@humanlayer/ui/components/diff-review/code-view-stack.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { DiffNavigationTarget } from '@humanlayer/ui/lib/diff-review/build-diff-navigation-index'
import type { DiffKeyboardRange } from '@humanlayer/ui/lib/diff-review/diff-keyboard-range'
import { Schema, Stream, Struct } from 'effect'

import { useTaskDiffFocusStore } from '@/hooks/stores/taskDiffFocusStore'

type FocusState = ReturnType<typeof useTaskDiffFocusStore.getState>

const targetOf = (state: FocusState, taskId: string): DiffNavigationTarget | null =>
	state.byTask[taskId]?.target ?? null

const rangeOf = (state: FocusState, taskId: string): DiffKeyboardRange | null => state.byTask[taskId]?.range ?? null

const showHintsOf = (state: FocusState, taskId: string): boolean => {
	const entry = state.byTask[taskId]
	return entry?.source === 'keyboard' && entry.showHints === true
}

export const WiredTaskDiffCodeViewStackProps = Schema.Struct({
	...Struct.omit(CodeViewStackPropsSchema.fields, ['focusedTarget', 'keyboardRange', 'showFocusHints']),
	taskId: Schema.String,
})

// Every event of the stack passes through to the parent unchanged.
export const WiredTaskDiffCodeViewStackEvents = CodeViewStackEvents

const WiredTaskDiffCodeViewStackMessage = UiSchema.TaggedEnum({
	ChangedFocusedTarget: { target: opaque<DiffNavigationTarget | null>() },
	ChangedKeyboardRange: { range: opaque<DiffKeyboardRange | null>() },
	ChangedShowFocusHints: { show: Schema.Boolean },
	ReportedStackEvent: { event: CodeViewStackEvents },
})

// Keeps Pierre's controlled selection reactive without subscribing the review workspace owner.
// Draw it as `WiredTaskDiffCodeViewStack(h, { props: { ...the stack's props without focusedTarget, keyboardRange and showFocusHints, taskId }, onEmit: (event) => ... })`.
// The React `ref` handle is the stack's `command` prop, which passes straight through.
export const WiredTaskDiffCodeViewStack = Html.component({
	name: 'WiredTaskDiffCodeViewStack',
	props: WiredTaskDiffCodeViewStackProps,
	model: Schema.Struct({
		focusedTarget: opaque<DiffNavigationTarget | null>(),
		keyboardRange: opaque<DiffKeyboardRange | null>(),
		showFocusHints: Schema.Boolean,
	}),
	message: WiredTaskDiffCodeViewStackMessage,
	events: CodeViewStackEvents,
	restore: false,
}).make({
	init: ({ props }) => {
		const state = useTaskDiffFocusStore.getState()
		return {
			focusedTarget: targetOf(state, props.taskId),
			keyboardRange: rangeOf(state, props.taskId),
			showFocusHints: showHintsOf(state, props.taskId),
		}
	},
	update: {
		ChangedFocusedTarget: ($, { target }) => $.evolve({ focusedTarget: target }),
		ChangedKeyboardRange: ($, { range }) => $.evolve({ keyboardRange: range }),
		ChangedShowFocusHints: ($, { show }) => $.evolve({ showFocusHints: show }),
		ReportedStackEvent: ($, { event }) => $.emit(event),
	},
	subscriptions: ({ props }) => [
		Subscription.make('focused-target', [props.taskId], ([taskId]) =>
			zustandStream(useTaskDiffFocusStore, (state) => targetOf(state, taskId)).pipe(
				Stream.map((target) => WiredTaskDiffCodeViewStackMessage.ChangedFocusedTarget({ target })),
			),
		),
		Subscription.make('keyboard-range', [props.taskId], ([taskId]) =>
			zustandStream(useTaskDiffFocusStore, (state) => rangeOf(state, taskId)).pipe(
				Stream.map((range) => WiredTaskDiffCodeViewStackMessage.ChangedKeyboardRange({ range })),
			),
		),
		Subscription.make('show-focus-hints', [props.taskId], ([taskId]) =>
			zustandStream(useTaskDiffFocusStore, (state) => showHintsOf(state, taskId)).pipe(
				Stream.map((show) => WiredTaskDiffCodeViewStackMessage.ChangedShowFocusHints({ show })),
			),
		),
	],
	view: (h, model) =>
		CodeViewStack(h, {
			props: {
				...h.props,
				focusedTarget: model.focusedTarget,
				keyboardRange: model.keyboardRange,
				showFocusHints: model.showFocusHints,
			},
			onEmit: (event) => WiredTaskDiffCodeViewStackMessage.ReportedStackEvent({ event }),
		}),
})
