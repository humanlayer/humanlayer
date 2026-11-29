import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { scopeManager } from '@/hooks/hotkeys/scopeManager'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { launchedSessionsCountStream } from '@/hooks/live-queries/useLaunchedSessionsCount.ui'
import { useHotkeyHelpStore } from '@/hooks/stores/hotkeyHelpStore'
import { useSessionOnboardingStore } from '@/hooks/stores/sessionOnboardingStore'
import { HOTKEYS_GUIDE_SHOWN_KEY } from '@/lib/preferences'

const FIRST_SESSION_GUIDE_DELAY_MS = 1500
const MINIMUM_LAUNCHED_SESSIONS = 5

// `useLocalStorage<boolean>` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this.
const readStoredJson = (key: string): string | null => window.localStorage.getItem(key)

const writeStoredJson = (key: string, value: unknown) => {
	const stringified = JSON.stringify(value)
	window.localStorage.setItem(key, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key, newValue: stringified }))
}

// An unreadable value is the hook's initial value, `false`.
const guideShownOf = (raw: string | null): boolean => {
	if (raw === null) {
		return false
	}
	try {
		const parsed: unknown = JSON.parse(raw)
		return Boolean(parsed)
	} catch {
		return false
	}
}

// What `useLocalStorage` did on mount: write the default for a key nothing stored yet.
const EnsureGuideShownDefault = Command.make(
	'app/first-session-hotkeys-guide/EnsureGuideShownDefault',
	{ args: {} },
	() =>
		Effect.sync(() => {
			if (readStoredJson(HOTKEYS_GUIDE_SHOWN_KEY) === null) {
				writeStoredJson(HOTKEYS_GUIDE_SHOWN_KEY, false)
			}
		}).pipe(Effect.as(Component.noop)),
)

// The render-time suppression: the phase tip must not open between the page painting and the guide's timer.
const SuppressPhaseTip = Command.make('app/first-session-hotkeys-guide/SuppressPhaseTip', { args: {} }, () =>
	Effect.sync(() => {
		useSessionOnboardingStore.getState().suppressPhaseTipForMount()
	}).pipe(Effect.as(Component.noop)),
)

const openGuideIfFree = () => {
	if (useHotkeyHelpStore.getState().isOpen) {
		return
	}
	// Another overlay owns the keyboard (draft launcher, phase tip, diff review, ...): don't stack, and leave the flag
	// unset so the guide tries again on the next session visit.
	const activeScope = scopeManager.getActiveScope()
	if (activeScope !== null && activeScope !== HOTKEY_SCOPES.SESSION_DETAIL) {
		return
	}
	useHotkeyHelpStore.getState().open()
	writeStoredJson(HOTKEYS_GUIDE_SHOWN_KEY, true)
}

// The mount effect: suppress the phase tip, open the guide after the delay, and release the suppression when the component goes.
const guideSessionStream = Stream.callback<never>(() =>
	Effect.acquireRelease(
		Effect.sync(() => {
			useSessionOnboardingStore.getState().suppressPhaseTipForMount()
		}),
		() =>
			Effect.sync(() => {
				useSessionOnboardingStore.getState().reset()
			}),
	).pipe(
		Effect.andThen(
			Effect.sleep(FIRST_SESSION_GUIDE_DELAY_MS).pipe(
				Effect.andThen(Effect.sync(openGuideIfFree)),
				Effect.forkScoped,
			),
		),
	),
)

const FirstSessionHotkeysGuide = Html.component({
	name: 'FirstSessionHotkeysGuide',
	props: Schema.Struct({}),
	model: Schema.Struct({ suppressesPhaseTipForMount: Schema.Boolean }),
	message: Schema.Never,
}).make({
	init: ($) => {
		// Read once: the React effect closed over the first render's value.
		const suppressesPhaseTipForMount = !guideShownOf(readStoredJson(HOTKEYS_GUIDE_SHOWN_KEY))
		const started = $.set({ suppressesPhaseTipForMount }).run(EnsureGuideShownDefault.make({}))
		return suppressesPhaseTipForMount ? started.run(SuppressPhaseTip.make({})) : started
	},
	update: ($) => $.model,
	subscriptions: ({ model }) => [
		model.suppressesPhaseTipForMount && Subscription.make('guide-session', guideSessionStream),
	],
	view: (h) => h.text(''),
})

const WiredFirstSessionHotkeysGuideMessage = UiSchema.TaggedEnum({
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedLaunchedSessionsCount: { count: Schema.Number },
})

// Opens the Hotkeys Guide (with its interactive playground) once, on the user's first visit to a session page after they
// have launched five sessions. It mounts inside the session detail page after session content has painted and waits a
// beat more. Draws nothing: `WiredFirstSessionHotkeysGuide(h, { props: {} })`.
export const WiredFirstSessionHotkeysGuide = Html.component({
	name: 'WiredFirstSessionHotkeysGuide',
	props: Schema.Struct({}),
	model: Schema.Struct({ userId: Schema.NullOr(Schema.String), launchedSessionsCount: Schema.Number }),
	message: WiredFirstSessionHotkeysGuideMessage,
}).make({
	init: () => ({ userId: null, launchedSessionsCount: 0 }),
	update: {
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedLaunchedSessionsCount: ($, { count }) => $.evolve({ launchedSessionsCount: count }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => WiredFirstSessionHotkeysGuideMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make('launched-sessions-count', [model.userId], ([userId]) =>
			launchedSessionsCountStream(userId).pipe(
				Stream.map((read) =>
					WiredFirstSessionHotkeysGuideMessage.ChangedLaunchedSessionsCount({
						count: read.data?.[0]?.count ?? 0,
					}),
				),
			),
		),
	],
	view: (h, model) =>
		model.launchedSessionsCount < MINIMUM_LAUNCHED_SESSIONS
			? h.text('')
			: FirstSessionHotkeysGuide(h, { props: {} }),
})
