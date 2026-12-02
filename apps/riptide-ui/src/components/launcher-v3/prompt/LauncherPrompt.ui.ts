import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { SlashCommand } from '@humanlayer/ui/components/rich-text-editor.ui'
import { RichTextEditor } from '@humanlayer/ui/components/rich-text-editor.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import type { LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'

import { LAUNCHER_FALLBACK_SLASH_COMMANDS } from './launcher-slash-commands'

export const NOOP_FILE_MENTION_SUGGESTION = {
	render: () => ({
		onStart: () => {},
		onUpdate: () => {},
		onExit: () => {},
		onKeyDown: () => false,
	}),
}

type LauncherPromptValue = LauncherV3FormValues['prompt']

// `submittable` and `acceptsFilePaste` stand for the React `onSubmit` and `onFilePaste` being given.
export const LauncherPromptProps = Schema.Struct({
	prompt: opaque<LauncherPromptValue>(),
	disabled: Schema.optional(Schema.Boolean),
	acceptsFilePaste: Schema.optional(Schema.Boolean),
	submittable: Schema.optional(Schema.Boolean),
	/** Key gesture that submits from the editor. Defaults to Mod+Enter. */
	submitShortcut: Schema.optional(Schema.Literals(['enter', 'mod+enter'])),
	slashCommands: Schema.optional(opaque<SlashCommand[]>()),
})

export const LauncherPromptMessage = UiSchema.TaggedEnum({
	ChangedEditorPrompt: { value: opaque<LauncherPromptValue>() },
	FocusedEditor: {},
	BlurredEditor: {},
	PastedEditorFiles: { files: Schema.Array(Schema.instanceOf(File)) },
	PressedEditorSubmit: {},
	PressedEnterHotkey: {},
	ClickedPromptPadding: {},
})

export const LauncherPromptEvents = UiSchema.TaggedEnum({
	ChangedPrompt: { value: opaque<LauncherPromptValue>() },
	BlurredPrompt: {},
	PastedFiles: { files: Schema.Array(Schema.instanceOf(File)) },
	RequestedSubmit: {},
})

// `LauncherPrompt(h, { props: { prompt, disabled?, acceptsFilePaste?, submittable?, submitShortcut?, slashCommands? }, onEmit: { ChangedPrompt: ({ value }) => msg, BlurredPrompt, PastedFiles: ({ files }) => msg, RequestedSubmit } })`.
export const LauncherPrompt = Html.component({
	name: 'LauncherPrompt',
	props: LauncherPromptProps,
	model: Schema.Struct({
		focused: Schema.Boolean,
		// The editor runs each new id once and ignores the one it mounts with.
		focusRequest: Schema.Number,
	}),
	message: LauncherPromptMessage,
	events: LauncherPromptEvents,
}).make({
	init: () => ({ focused: false, focusRequest: 0 }),
	update: {
		ChangedEditorPrompt: ($, { value }) => $.emit(LauncherPromptEvents.ChangedPrompt({ value })),
		FocusedEditor: ($) => $.evolve({ focused: true }),
		BlurredEditor: ($) => $.evolve({ focused: false }).emit(LauncherPromptEvents.BlurredPrompt()),
		PastedEditorFiles: ($, { files }) => $.emit(LauncherPromptEvents.PastedFiles({ files })),
		PressedEditorSubmit: ($) => $.emit(LauncherPromptEvents.RequestedSubmit()),
		PressedEnterHotkey: ($) => $.evolve({ focusRequest: (id) => id + 1 }),
		ClickedPromptPadding: ($) => $.evolve({ focusRequest: (id) => id + 1 }),
	},
	subscriptions: ({ props }) => [
		props.disabled !== true &&
			Subscription.make(
				'enter-hotkey',
				hotkeyStream('enter', {
					enableOnFormTags: false,
					enableOnContentEditable: false,
					scopes: [HOTKEY_SCOPES.TASK_NEW],
					// The hook did nothing while something other than the page body held focus.
					ignoreEventWhen: () => document.activeElement !== null && document.activeElement !== document.body,
					preventDefault: true,
				}).pipe(Stream.map(() => LauncherPromptMessage.PressedEnterHotkey())),
			),
	],
	view: (h, model) => {
		const { prompt, submitShortcut = 'mod+enter', slashCommands = LAUNCHER_FALLBACK_SLASH_COMMANDS } = h.props
		return h.section
			.attrs({ 'aria-label': 'Task prompt' })
			.class('min-w-0 bg-transparent')
			.children(
				// Padding forwards pointer focus to the nested editor.
				h.div
					.class('min-h-[190px] cursor-text p-4')
					.on('click', LauncherPromptMessage.ClickedPromptPadding())
					.children(
						RichTextEditor(h, {
							props: {
								value: prompt,
								ariaLabel: 'Task prompt',
								placeholder: model.focused ? 'Describe a task...' : 'ENTER to type something',
								disabled: h.props.disabled ?? false,
								class: 'max-h-[min(25vh,200px)] text-base',
								slashCommands,
								showSkillsHint: true,
								fileMentionSuggestion: NOOP_FILE_MENTION_SUGGESTION,
								submittable: h.props.submittable ?? false,
								submitShortcut,
								acceptsFilePaste: h.props.acceptsFilePaste ?? false,
								autoFocus: 'start',
								command:
									model.focusRequest === 0 ? undefined : { id: model.focusRequest, action: 'focus' },
							},
							onEmit: {
								Changed: ({ value }) => LauncherPromptMessage.ChangedEditorPrompt({ value }),
								RequestedSubmit: () => LauncherPromptMessage.PressedEditorSubmit(),
								Focused: () => LauncherPromptMessage.FocusedEditor(),
								Blurred: () => LauncherPromptMessage.BlurredEditor(),
								PastedFiles: ({ files }) => LauncherPromptMessage.PastedEditorFiles({ files }),
								Created: () => undefined,
							},
						}),
					),
			)
	},
})
