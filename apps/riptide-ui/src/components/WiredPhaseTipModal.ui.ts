import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { useSessionOnboardingStore } from '@/hooks/stores/sessionOnboardingStore'
import { DISMISSED_TIP_TYPES_KEY, TIP_MODAL_SHOWN_SESSIONS_KEY, TIPS_SILENCED_KEY } from '@/lib/preferences'
import { getLatestInvokedRpiPhase } from '@/utils/phase-tips'

import { PhaseTipModal } from './PhaseTipModal.ui'

// `useLocalStorage` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this, which keeps both worlds in step.
export const readStoredJson = (key: string): string | null => window.localStorage.getItem(key)

export const writeStoredJson = (key: string, value: unknown) => {
	const stringified = JSON.stringify(value)
	window.localStorage.setItem(key, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key, newValue: stringified }))
}

const storedJsonStream = (key: string): Stream.Stream<string | null> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: () => readStoredJson(key),
	})

const booleanOf = (raw: string | null): boolean => {
	const parsed: unknown = raw ? JSON.parse(raw) : false
	return parsed === true
}

export const stringsOf = (raw: string | null): ReadonlyArray<string> => {
	const parsed: unknown = raw ? JSON.parse(raw) : []
	return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : []
}

export const WiredPhaseTipModalProps = Schema.Struct({
	session: Schema.Struct({
		id: Schema.optional(Schema.String),
		labels: Schema.optional(Schema.Unknown),
	}),
	events: opaque<readonly ConversationEvent[]>(),
})

const WiredPhaseTipModalMessage = UiSchema.TaggedEnum({
	ChangedDismissedTipTypes: { value: Schema.Array(Schema.String) },
	ChangedTipsSilenced: { value: Schema.Boolean },
	ChangedShownSessions: { value: Schema.Array(Schema.String) },
	ChangedPhaseTipSuppressed: { suppressed: Schema.Boolean },
	ChangedPhase: {},
	RequestedClosePhaseTip: {},
	RequestedDontShowPhase: {},
	RequestedNeverShowTips: {},
})

// What `useLocalStorage` did on mount: write the default for a key nothing stored yet.
const EnsurePhaseTipPreferences = Command.make('app/phase-tip-modal/EnsurePhaseTipPreferences', { args: {} }, () =>
	Effect.sync(() => {
		if (readStoredJson(DISMISSED_TIP_TYPES_KEY) === null) {
			writeStoredJson(DISMISSED_TIP_TYPES_KEY, [])
		}
		if (readStoredJson(TIPS_SILENCED_KEY) === null) {
			writeStoredJson(TIPS_SILENCED_KEY, false)
		}
		if (readStoredJson(TIP_MODAL_SHOWN_SESSIONS_KEY) === null) {
			writeStoredJson(TIP_MODAL_SHOWN_SESSIONS_KEY, [])
		}
	}).pipe(Effect.as(Component.noop)),
)

// `setShownSessions((prev) => [...prev, sessionId])`.
const MarkSessionShown = Command.make(
	'app/phase-tip-modal/MarkSessionShown',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) =>
		Effect.sync(() => {
			writeStoredJson(TIP_MODAL_SHOWN_SESSIONS_KEY, [
				...stringsOf(readStoredJson(TIP_MODAL_SHOWN_SESSIONS_KEY)),
				sessionId,
			])
		}).pipe(Effect.as(Component.noop)),
)

// `setDismissedTipTypes((prev) => [...prev, phase])`.
const DismissTipType = Command.make(
	'app/phase-tip-modal/DismissTipType',
	{ args: { phase: Schema.String } },
	({ phase }) =>
		Effect.sync(() => {
			writeStoredJson(DISMISSED_TIP_TYPES_KEY, [...stringsOf(readStoredJson(DISMISSED_TIP_TYPES_KEY)), phase])
		}).pipe(Effect.as(Component.noop)),
)

// `setTipsSilenced(true)`.
const SilenceTips = Command.make('app/phase-tip-modal/SilenceTips', { args: {} }, () =>
	Effect.sync(() => writeStoredJson(TIPS_SILENCED_KEY, true)).pipe(Effect.as(Component.noop)),
)

type Props = typeof WiredPhaseTipModalProps.Type
type Model = {
	readonly dismissedTipTypes: ReadonlyArray<string>
	readonly tipsSilenced: boolean
	readonly shownSessions: ReadonlyArray<string>
	readonly dismissed: boolean
	readonly phaseTipSuppressedForMount: boolean
}

const shownIn = (model: Model, props: Props): boolean =>
	props.session.id !== undefined && props.session.id !== '' && model.shownSessions.includes(props.session.id)

// `markSessionShown`'s guard: the session to record, or nothing when it has no id or was recorded already.
const unshownSessionId = (model: Model, props: Props): string | undefined =>
	props.session.id && !model.shownSessions.includes(props.session.id) ? props.session.id : undefined

// The tip of the latest RPI skill the agent invoked, in a dialog the reader can dismiss for the phase, the session or for good.
// Draw it as `WiredPhaseTipModal(h, { props: { session: { id, labels }, events } })`.
export const WiredPhaseTipModal = Html.component({
	name: 'WiredPhaseTipModal',
	props: WiredPhaseTipModalProps,
	model: Schema.Struct({
		dismissedTipTypes: Schema.Array(Schema.String),
		tipsSilenced: Schema.Boolean,
		shownSessions: Schema.Array(Schema.String),
		dismissed: Schema.Boolean,
		phaseTipSuppressedForMount: Schema.Boolean,
	}),
	message: WiredPhaseTipModalMessage,
	restore: false,
}).make({
	init: ($) =>
		$.set({
			dismissedTipTypes: stringsOf(readStoredJson(DISMISSED_TIP_TYPES_KEY)),
			tipsSilenced: booleanOf(readStoredJson(TIPS_SILENCED_KEY)),
			shownSessions: stringsOf(readStoredJson(TIP_MODAL_SHOWN_SESSIONS_KEY)),
			dismissed: false,
			phaseTipSuppressedForMount: useSessionOnboardingStore.getState().phaseTipSuppressedForMount,
		}).run(EnsurePhaseTipPreferences.make({})),
	update: {
		ChangedDismissedTipTypes: ($, { value }) => $.evolve({ dismissedTipTypes: value }),
		ChangedTipsSilenced: ($, { value }) => $.evolve({ tipsSilenced: value }),
		ChangedShownSessions: ($, { value }) => $.evolve({ shownSessions: value }),
		ChangedPhaseTipSuppressed: ($, { suppressed }) => $.evolve({ phaseTipSuppressedForMount: suppressed }),
		// The "adjust state during render" reset: a new phase brings the tip back.
		ChangedPhase: ($) => $.evolve({ dismissed: false }),
		RequestedClosePhaseTip: ($) => {
			const closed = $.evolve({ dismissed: true })
			const sessionId = unshownSessionId($.model, $.props)
			return sessionId === undefined ? closed : closed.run(MarkSessionShown.make({ sessionId }))
		},
		RequestedDontShowPhase: ($) => {
			const phase = getLatestInvokedRpiPhase($.props.events)
			const closed = $.evolve({ dismissed: true })
			const dismissedType = phase === null ? closed : closed.run(DismissTipType.make({ phase }))
			const sessionId = unshownSessionId($.model, $.props)
			return sessionId === undefined ? dismissedType : dismissedType.run(MarkSessionShown.make({ sessionId }))
		},
		RequestedNeverShowTips: ($) => {
			const silenced = $.evolve({ dismissed: true }).run(SilenceTips.make({}))
			const sessionId = unshownSessionId($.model, $.props)
			return sessionId === undefined ? silenced : silenced.run(MarkSessionShown.make({ sessionId }))
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make(
			'dismissed-tip-types',
			storedJsonStream(DISMISSED_TIP_TYPES_KEY).pipe(
				Stream.map((raw) => WiredPhaseTipModalMessage.ChangedDismissedTipTypes({ value: stringsOf(raw) })),
			),
		),
		Subscription.make(
			'tips-silenced',
			storedJsonStream(TIPS_SILENCED_KEY).pipe(
				Stream.map((raw) => WiredPhaseTipModalMessage.ChangedTipsSilenced({ value: booleanOf(raw) })),
			),
		),
		Subscription.make(
			'shown-sessions',
			storedJsonStream(TIP_MODAL_SHOWN_SESSIONS_KEY).pipe(
				Stream.map((raw) => WiredPhaseTipModalMessage.ChangedShownSessions({ value: stringsOf(raw) })),
			),
		),
		Subscription.make(
			'phase-tip-suppressed',
			zustandStream(useSessionOnboardingStore, (state) => state.phaseTipSuppressedForMount).pipe(
				Stream.map((suppressed) => WiredPhaseTipModalMessage.ChangedPhaseTipSuppressed({ suppressed })),
			),
		),
		// Starts once per phase, so each new phase resets `dismissed`.
		Subscription.make('phase', [getLatestInvokedRpiPhase(props.events)], () =>
			Stream.make(WiredPhaseTipModalMessage.ChangedPhase()),
		),
	],
	view: (h, model) => {
		const phase = getLatestInvokedRpiPhase(h.props.events)
		if (!phase) {
			return h.text('')
		}
		const open =
			!model.dismissed &&
			!model.tipsSilenced &&
			!model.dismissedTipTypes.includes(phase) &&
			!shownIn(model, h.props) &&
			!model.phaseTipSuppressedForMount
		return PhaseTipModal(h, {
			props: { open, phase },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => WiredPhaseTipModalMessage.RequestedClosePhaseTip(),
				Dismissed: () => WiredPhaseTipModalMessage.RequestedClosePhaseTip(),
				RequestedDontShowPhase: () => WiredPhaseTipModalMessage.RequestedDontShowPhase(),
				RequestedNeverShowTips: () => WiredPhaseTipModalMessage.RequestedNeverShowTips(),
			},
		})
	},
})
