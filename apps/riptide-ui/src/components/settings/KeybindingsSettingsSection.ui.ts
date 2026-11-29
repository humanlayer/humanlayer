import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { type ArchiveKeybinding, type SendMessageKeybinding, useSettingsStore } from '@/hooks/stores/settingsStore'
import { resolveKeybindingDisplay, shortcutKeycaps } from '@/hotkeysCatalog'

const ArchiveKeybindingSchema = Schema.Literals(['e', 'mod+e'])
const SendMessageKeybindingSchema = Schema.Literals(['enter', 'mod+enter'])
const isArchiveKeybinding = Schema.is(ArchiveKeybindingSchema)
const isSendMessageKeybinding = Schema.is(SendMessageKeybindingSchema)

export const KeybindingsSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedArchiveKeybinding: { binding: ArchiveKeybindingSchema },
	ChangedSendMessageKeybinding: { binding: SendMessageKeybindingSchema },
	PickedArchiveKeybinding: { binding: ArchiveKeybindingSchema },
	PickedSendMessageKeybinding: { binding: SendMessageKeybindingSchema },
})

export const WriteArchiveKeybinding = Command.make(
	'app/settings/WriteArchiveKeybinding',
	{ args: { binding: ArchiveKeybindingSchema } },
	({ binding }) =>
		Effect.sync(() => useSettingsStore.getState().setArchiveKeybinding(binding)).pipe(Effect.as(Component.noop)),
)

const WriteSendMessageKeybinding = Command.make(
	'app/settings/WriteSendMessageKeybinding',
	{ args: { binding: SendMessageKeybindingSchema } },
	({ binding }) =>
		Effect.sync(() => useSettingsStore.getState().setSendMessageKeybinding(binding)).pipe(
			Effect.as(Component.noop),
		),
)

function formatKeybindingOption(binding: ArchiveKeybinding | SendMessageKeybinding): string {
	return shortcutKeycaps(resolveKeybindingDisplay(binding)).join(' ')
}

const ARCHIVE_ITEMS = [
	{ value: 'mod+e', label: formatKeybindingOption('mod+e') },
	{ value: 'e', label: 'E' },
]

const SEND_MESSAGE_ITEMS = [
	{ value: 'mod+enter', label: formatKeybindingOption('mod+enter') },
	{ value: 'enter', label: 'Enter' },
]

/**
 * Device-only keybinding choices. Values write straight to the persisted
 * settings store; there is no server call. Option labels show the
 * platform-primary modifier (`mod` renders as ⌘ on Apple platforms and Ctrl
 * elsewhere), matching the keycap conventions in `hotkeysCatalog.ts`.
 */
export const KeybindingsSettingsSection = Html.component({
	name: 'KeybindingsSettingsSection',
	model: Schema.Struct({ archive: ArchiveKeybindingSchema, sendMessage: SendMessageKeybindingSchema }),
	message: KeybindingsSettingsSectionMessage,
}).make({
	init: ($) =>
		$.set({
			archive: useSettingsStore.getState().archiveKeybinding,
			sendMessage: useSettingsStore.getState().sendMessageKeybinding,
		}),
	update: {
		ChangedArchiveKeybinding: ($, { binding }) => $.evolve({ archive: binding }),
		ChangedSendMessageKeybinding: ($, { binding }) => $.evolve({ sendMessage: binding }),
		PickedArchiveKeybinding: ($, { binding }) =>
			$.evolve({ archive: binding }).run(WriteArchiveKeybinding.make({ binding })),
		PickedSendMessageKeybinding: ($, { binding }) =>
			$.evolve({ sendMessage: binding }).run(WriteSendMessageKeybinding.make({ binding })),
	},
	subscriptions: () => [
		Subscription.make(
			'archive-keybinding',
			zustandStream(useSettingsStore, (state) => state.archiveKeybinding).pipe(
				Stream.map((binding) => KeybindingsSettingsSectionMessage.ChangedArchiveKeybinding({ binding })),
			),
		),
		Subscription.make(
			'send-message-keybinding',
			zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding).pipe(
				Stream.map((binding) => KeybindingsSettingsSectionMessage.ChangedSendMessageKeybinding({ binding })),
			),
		),
	],
	view: (h, model) =>
		h.div.class('max-w-3xl divide-y divide-border').children(
			Select(h, {
				key: 'archive',
				props: { items: ARCHIVE_ITEMS, value: model.archive, id: 'archive-keybinding' },
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => undefined,
					Picked: ({ value }) =>
						isArchiveKeybinding(value)
							? KeybindingsSettingsSectionMessage.PickedArchiveKeybinding({ binding: value })
							: undefined,
				},
				view: (select) =>
					h.div
						.class(
							'flex flex-col items-stretch gap-3 py-5 first:pt-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6',
						)
						.children(
							h.div
								.class('min-w-0 space-y-1')
								.children(
									Label(h).attr('for', 'archive-keybinding').children('Archive'),
									h.p
										.class('text-sm text-muted-foreground')
										.children(
											'Archive the focused task or session anywhere archiving is available.',
										),
								),
							SelectContent(h, select, {
								children: [
									SelectItem(h, select, {
										value: 'mod+e',
										children: [formatKeybindingOption('mod+e')],
									}),
									SelectItem(h, select, { value: 'e', children: ['E'] }),
								],
							}),
							SelectTrigger(h, select, {
								class: 'w-full shrink-0 sm:w-[200px]',
								children: [SelectValue(h, select)],
							}),
						),
			}),
			Select(h, {
				key: 'send-message',
				props: { items: SEND_MESSAGE_ITEMS, value: model.sendMessage, id: 'send-message-keybinding' },
				onEmit: {
					RequestedOpen: () => undefined,
					RequestedClose: () => undefined,
					Picked: ({ value }) =>
						isSendMessageKeybinding(value)
							? KeybindingsSettingsSectionMessage.PickedSendMessageKeybinding({ binding: value })
							: undefined,
				},
				view: (select) =>
					h.div
						.class(
							'flex flex-col items-stretch gap-3 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6',
						)
						.children(
							h.div
								.class('min-w-0 space-y-1')
								.children(
									Label(h).attr('for', 'send-message-keybinding').children('Send message'),
									h.p
										.class('text-sm text-muted-foreground')
										.children(
											'Send from the task and session composers. With Enter selected, Shift Enter inserts a line break.',
										),
								),
							SelectContent(h, select, {
								children: [
									SelectItem(h, select, {
										value: 'mod+enter',
										children: [formatKeybindingOption('mod+enter')],
									}),
									SelectItem(h, select, { value: 'enter', children: ['Enter'] }),
								],
							}),
							SelectTrigger(h, select, {
								class: 'w-full shrink-0 sm:w-[200px]',
								children: [SelectValue(h, select)],
							}),
						),
			}),
		),
})
