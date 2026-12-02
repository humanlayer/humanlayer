import { Data, Stream } from 'effect'

import type { SessionsTab } from '@/components/sessions-page/SessionsPage.ui'
import { hotkeyStream } from '@/effect-ui/hotkeys.ui'

import type { HotkeyScope } from './hotkeys/scopes'

// What a sessions-page hotkey asked for: a tab to show, or a create request.
export type SessionsPageHotkeyAction = Data.TaggedEnum<{
	SelectTab: { readonly tab: SessionsTab }
	CreateSession: {}
	CreateTask: {}
}>

export const SessionsPageHotkeyAction = Data.taggedEnum<SessionsPageHotkeyAction>()

// The hook's `isHotkeysEnabled`: declare the Subscription only while this holds.
export const sessionsPageHotkeysEnabled = (input: {
	readonly enabled?: boolean
	readonly isEditing?: boolean
	readonly isCommandPaletteOpen?: boolean
}): boolean => (input.enabled ?? true) && !(input.isEditing ?? false) && !(input.isCommandPaletteOpen ?? false)

const tabsOf = (showContextShards: boolean): SessionsTab[] =>
	showContextShards ? ['tasks', 'sessions', 'drafts', 'context-shards'] : ['tasks', 'sessions', 'drafts']

const selectTab = (tab: SessionsTab | undefined): Stream.Stream<SessionsPageHotkeyAction> =>
	tab === undefined ? Stream.empty : Stream.make(SessionsPageHotkeyAction.SelectTab({ tab }))

// `useSessionsPageHotkeys(...)` as one Stream: 1, 2, 3 pick a tab, Tab and Shift+Tab cycle through the tabs, c asks
// for a session and t for a task (t also stops the key reaching other listeners, as the hook's callback did, even when
// the caller has no task to create). Declare it only while `sessionsPageHotkeysEnabled(...)`, keyed on the primitives:
//   Subscription.make('sessions-page-hotkeys', [scope, activeTab, showContextShards], ([scope, activeTab, shards]) =>
//     sessionsPageHotkeyStream({ scope, activeTab, showContextShards: shards }).pipe(Stream.map(toMessage)))
export const sessionsPageHotkeyStream = (input: {
	readonly scope: HotkeyScope
	readonly activeTab: SessionsTab
	readonly showContextShards?: boolean
}): Stream.Stream<SessionsPageHotkeyAction> => {
	const { scope, activeTab } = input
	const tabs = tabsOf(input.showContextShards ?? false)
	const options = { scopes: [scope], preventDefault: true }
	const formOptions = { ...options, enableOnFormTags: false }
	const tabKey = (hotkey: string, tab: SessionsTab) =>
		hotkeyStream(hotkey, options).pipe(Stream.flatMap(() => selectTab(tab)))
	const cycle = (hotkey: string, step: number) =>
		hotkeyStream(hotkey, options).pipe(
			Stream.flatMap(() => {
				const index = (tabs.indexOf(activeTab) + step + tabs.length) % tabs.length
				return selectTab(tabs[index])
			}),
		)
	return Stream.mergeAll(
		[
			tabKey('1', 'tasks'),
			tabKey('2', 'sessions'),
			tabKey('3', 'drafts'),
			cycle('tab', 1),
			cycle('shift+tab', -1),
			hotkeyStream('c', formOptions).pipe(Stream.map(() => SessionsPageHotkeyAction.CreateSession())),
			hotkeyStream('t', { ...formOptions, stopPropagation: true }).pipe(
				Stream.map(() => SessionsPageHotkeyAction.CreateTask()),
			),
		],
		{ concurrency: 'unbounded' },
	)
}
