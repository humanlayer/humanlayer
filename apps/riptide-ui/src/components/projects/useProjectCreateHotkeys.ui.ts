import { Subscription } from '@effect/ui'
import { Stream } from 'effect'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

// `useProjectCreateHotkeys` as the Subscriptions a component lists: `subscriptions: ($) => [...projectCreateHotkeys({ enabled, onBack, onSubmit })]`.
// `onBack` and `onSubmit` are the messages the two keys report.
export const projectCreateHotkeys = <Msg>(input: {
	readonly enabled: boolean
	readonly onBack: Msg
	readonly onSubmit: Msg
}) =>
	input.enabled
		? [
				Subscription.make(
					'project-create-hotkey-escape',
					hotkeyStream('Escape', {
						scopes: [HOTKEY_SCOPES.PROJECT_CREATE_PAGE],
						enableOnFormTags: false,
						enableOnContentEditable: false,
						preventDefault: true,
					}).pipe(Stream.map(() => input.onBack)),
				),
				Subscription.make(
					'project-create-hotkey-submit',
					hotkeyStream('mod+enter', {
						scopes: [HOTKEY_SCOPES.PROJECT_CREATE_PAGE],
						enableOnFormTags: true,
						enableOnContentEditable: true,
						preventDefault: true,
						stopPropagation: true,
					}).pipe(Stream.map(() => input.onSubmit)),
				),
			]
		: []
