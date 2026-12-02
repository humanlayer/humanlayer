import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { Check, Loader2 } from 'lucide'

import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { GitHubRepositoryPicker } from '@/components/GitHubRepositoryPicker.ui'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'
import type { LauncherV3TicketProvider } from '@/modules/launcher-v3/launcher-v3-form'

import { TICKET_PROVIDER_LABELS } from './launcher-attachment-types'

export const PROVIDER_PLACEHOLDERS: Readonly<Record<LauncherV3TicketProvider, string>> = {
	linear: 'ENG-123 or https://linear.app/acme/issue/ENG-123/title',
	jira: 'PROJ-123',
	github: 'Issue number or GitHub issue URL',
}

export const LauncherTicketDialogProps = Schema.Struct({
	/** The dialog is open while a provider is being attached. */
	provider: Schema.NullOr(opaque<LauncherV3TicketProvider>()),
	input: Schema.String,
	loading: Schema.Boolean,
	error: Schema.NullOr(Schema.String),
	/** Resolved display name; attaching is possible once this exists. */
	resolvedName: Schema.NullOr(Schema.String),
	githubRepositories: opaque<readonly GitHubRepositoryOption[]>(),
	selectedGitHubRepositoryId: Schema.NullOr(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
})

export const LauncherTicketDialogMessage = UiSchema.TaggedEnum({
	UpdatedTicketInput: { value: Schema.String },
	PressedTicketInputEnter: {},
	PickedGitHubRepositoryOption: { repository: opaque<GitHubRepositoryOption>() },
	ClickedCancel: {},
	ClickedAttach: {},
	PressedAttachHotkey: {},
	PressedEscapeHotkey: {},
	RequestedCloseDialog: {},
})

export const LauncherTicketDialogEvents = UiSchema.TaggedEnum({
	UpdatedInput: { value: Schema.String },
	PickedGitHubRepository: { repository: opaque<GitHubRepositoryOption>() },
	RequestedAttach: {},
	RequestedClose: {},
})

const HOTKEY_OPTIONS = {
	enableOnFormTags: true,
	enableOnContentEditable: true,
	scopes: [HOTKEY_SCOPES.LAUNCHER_TICKET_DIALOG],
	preventDefault: true,
	stopPropagation: true,
} as const

// React's `autoFocus` on the ticket field.
// The dialog and the repository picker move focus as they mount, so it is taken again two frames on.
const FocusTicketInput = Mount.make('FocusTicketInput', {}, (node: HTMLInputElement) =>
	Effect.sync(() => {
		node.focus()
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				if (node.isConnected && node.ownerDocument.activeElement !== node) {
					node.focus()
				}
			}),
		)
		return Component.noop
	}),
)

const canAttachOf = (props: typeof LauncherTicketDialogProps.Type) =>
	props.provider !== null && props.disabled !== true && !props.loading && props.resolvedName !== null

/**
 * Modal ticket lookup: enter an ID or URL, watch it resolve, then attach.
 * `LauncherTicketDialog(h, { props: { provider, input, loading, error, resolvedName, githubRepositories, selectedGitHubRepositoryId, disabled? }, onEmit: { UpdatedInput: ({ value }) => msg, PickedGitHubRepository: ({ repository }) => msg, RequestedAttach, RequestedClose } })`.
 */
export const LauncherTicketDialog = Html.component({
	name: 'LauncherTicketDialog',
	props: LauncherTicketDialogProps,
	model: Schema.Struct({}),
	message: LauncherTicketDialogMessage,
	events: LauncherTicketDialogEvents,
}).make({
	init: () => ({}),
	update: {
		UpdatedTicketInput: ($, { value }) => $.emit(LauncherTicketDialogEvents.UpdatedInput({ value })),
		PressedTicketInputEnter: ($) =>
			canAttachOf($.props) ? $.emit(LauncherTicketDialogEvents.RequestedAttach()) : $.model,
		PickedGitHubRepositoryOption: ($, { repository }) =>
			$.emit(LauncherTicketDialogEvents.PickedGitHubRepository({ repository })),
		ClickedCancel: ($) => $.emit(LauncherTicketDialogEvents.RequestedClose()),
		ClickedAttach: ($) => $.emit(LauncherTicketDialogEvents.RequestedAttach()),
		PressedAttachHotkey: ($) =>
			canAttachOf($.props) ? $.emit(LauncherTicketDialogEvents.RequestedAttach()) : $.model,
		PressedEscapeHotkey: ($) => $.emit(LauncherTicketDialogEvents.RequestedClose()),
		RequestedCloseDialog: ($) => $.emit(LauncherTicketDialogEvents.RequestedClose()),
	},
	subscriptions: ({ props }) => [
		props.provider !== null &&
			Subscription.make(
				'ticket-dialog-attach-hotkey',
				hotkeyStream(hotkeysCatalog.textEditing.shortcuts.launchDraft.reactHotkeys, HOTKEY_OPTIONS).pipe(
					Stream.map(() => LauncherTicketDialogMessage.PressedAttachHotkey()),
				),
			),
		props.provider !== null &&
			Subscription.make(
				'ticket-dialog-escape-hotkey',
				hotkeyStream('escape', HOTKEY_OPTIONS).pipe(
					Stream.map(() => LauncherTicketDialogMessage.PressedEscapeHotkey()),
				),
			),
		props.provider !== null &&
			Subscription.make(
				'ticket-dialog-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.LAUNCHER_TICKET_DIALOG,
					rootScopeDisabled: true,
					componentName: 'LauncherTicketDialog',
				}),
			),
	],
	view: (h) => {
		const { provider, input, loading, error, resolvedName, githubRepositories, selectedGitHubRepositoryId } =
			h.props
		if (provider === null) {
			return h.text('')
		}
		const disabled = h.props.disabled ?? false
		const canAttach = canAttachOf(h.props)
		const label = TICKET_PROVIDER_LABELS[provider]
		const submitShortcut = formatShortcut(hotkeysCatalog.textEditing.shortcuts.launchDraft.display)
		const lookupStatus = (() => {
			if (loading) {
				return h.span
					.class('flex items-center gap-1.5 text-muted-foreground')
					.children(Icon(h, 'Loader2', Loader2, { class: 'size-3 animate-spin' }), ' Looking up ticket...')
			}
			if (error) {
				return h.p.attrs({ role: 'alert' }).class('text-destructive').children(error)
			}
			if (resolvedName) {
				return h.span
					.class('flex w-full min-w-0 items-center gap-1.5 overflow-hidden text-[var(--terminal-success)]')
					.children(
						Icon(h, 'Check', Check, { class: 'size-3 shrink-0' }),
						h.span.class('min-w-0 truncate').children(resolvedName),
					)
			}
			return null
		})()

		return Dialog(h, {
			props: { open: true },
			onEmit: {
				RequestedOpen: () => undefined,
				// Radix's `onEscapeKeyDown` was prevented: Escape closes through the hotkey.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' ? undefined : LauncherTicketDialogMessage.RequestedCloseDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'min-w-0 sm:max-w-2xl',
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog).children(`Attach a ${label} ticket`),
							DialogDescription(h, dialog).children(
								`Paste a ${label} ${provider === 'jira' ? 'issue key' : 'issue ID or URL'}. The resolved ticket is imported into the task.`,
							),
						),
						h.div.class('min-w-0 space-y-3').children(
							provider === 'github' &&
								GitHubRepositoryPicker(h, {
									parent: h.div,
									parentAttrs: { role: 'group', 'aria-label': 'GitHub repository' },
									repositories: githubRepositories,
									selectedRepositoryId: selectedGitHubRepositoryId,
									onSelect: (repository) =>
										LauncherTicketDialogMessage.PickedGitHubRepositoryOption({ repository }),
									disabled,
								}),
							Input(h)
								.attrs({
									'aria-label': `${label} ticket`,
									placeholder: PROVIDER_PLACEHOLDERS[provider],
								})
								.value(input)
								.disabled(disabled)
								.on('input', ({ value }) => LauncherTicketDialogMessage.UpdatedTicketInput({ value }))
								.on(
									'keydown',
									({ key, meta, ctrl }) =>
										key === 'Enter' && !meta && !ctrl
											? LauncherTicketDialogMessage.PressedTicketInputEnter()
											: undefined,
									{ preventDefault: true },
								)
								.onMount(FocusTicketInput()),
							h.div
								.attrs({ 'aria-live': 'polite' })
								.class('min-h-5 min-w-0 text-xs')
								.children(lookupStatus),
						),
						DialogFooter(h).children(
							Button(h, { type: 'button', variant: 'secondary' })
								.on('click', LauncherTicketDialogMessage.ClickedCancel())
								.children('Cancel ', KeyboardShortcut(h, { size: 'xs' }).children('Esc')),
							Button(h, { type: 'button' })
								.disabled(!canAttach)
								.on('click', LauncherTicketDialogMessage.ClickedAttach())
								.children(
									'Attach ticket ',
									KeyboardShortcut(h, { size: 'xs' }).children(submitShortcut),
								),
						),
					],
				}) ?? h.text(''),
		})
	},
})
