import { Command, Component, UiSchema } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { BypassPermissionsDialog } from '@humanlayer/ui/components/bypass-permissions-dialog.ui'
import { DraftLauncherForm } from '@humanlayer/ui/components/draft-launcher-form.ui'
import type { SlashCommand } from '@humanlayer/ui/components/slash-command-list.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { Content } from '@tiptap/core'
import { Effect, Schema } from 'effect'

// No-op file mention suggestion: enables the file-mention node type in the editor without wiring up the autocomplete popup.
const NOOP_FILE_MENTION_SUGGESTION = {
	render: () => ({
		onStart: () => {},
		onUpdate: () => {},
		onExit: () => {},
		onKeyDown: () => false,
	}),
}

const EMPTY_DIRECTORIES: readonly string[] = []

// Mock slash commands for Storybook
const MOCK_SLASH_COMMANDS: SlashCommand[] = [
	{ name: '/help', source: 'global' },
	{ name: '/clear', source: 'global' },
	{ name: '/research', source: 'local' },
	{ name: '/implement', source: 'local' },
	{ name: '/test', source: 'local' },
	{ name: '/cl:research_codebase', source: 'bundled' },
	{ name: '/cl:create_plan', source: 'bundled' },
]

const PermissionsModeNoBypass = Schema.Literals(['default', 'accept_edits', 'auto'])

const SUBMIT_DELAY = '1500 millis'

export const DraftLauncherFormWrapperProps = Schema.Struct({
	initialTitle: Schema.optional(Schema.String),
	initialWorkingDir: Schema.optional(Schema.String),
	initialContent: Schema.optional(opaque<Content | null>()),
	initialModel: Schema.optional(Schema.String),
	recentDirectories: Schema.optional(Schema.Array(Schema.String)),
	pendingUploadCount: Schema.optional(Schema.Number),
	/** Show the update-task-dir checkbox (simulates a valid, non-matching working directory) */
	showUpdateTaskDirCheckbox: Schema.optional(Schema.Boolean),
	/** Initial value of the update-task-dir checkbox */
	initialUpdateTaskDir: Schema.optional(Schema.Boolean),
	/** Label for the update-task-dir checkbox */
	updateTaskDirCheckboxLabel: Schema.optional(Schema.String),
})

// `onLaunch(data)` and `onDiscard()`.
export const DraftLauncherFormWrapperEvents = UiSchema.TaggedEnum({
	Launched: {
		title: Schema.String,
		workingDir: Schema.String,
		content: opaque<Content | null>(),
		model: Schema.String,
		bypassEnabled: Schema.Boolean,
		permissionsMode: PermissionsModeNoBypass,
	},
	Discarded: {},
})

const DraftLauncherFormWrapperMessage = UiSchema.TaggedEnum({
	UpdatedTitle: { title: Schema.String },
	UpdatedWorkingDir: { workingDir: Schema.String },
	UpdatedContent: { content: opaque<Content>() },
	PickedModel: { model: Schema.String },
	ToggledBypass: {},
	PickedPermissionMode: { mode: PermissionsModeNoBypass },
	ToggledUpdateTaskDir: { checked: Schema.Boolean },
	RequestedSubmit: {},
	RequestedDiscard: {},
	PressedLaunchShortcut: {},
	PressedDiscardShortcut: {},
	PressedEscapeInField: {},
	RequestedCloseBypassDialog: {},
	ConfirmedBypassDialog: {},
	// What the form held when the launch started: React's `handleSubmit` passed those values after the wait.
	CompletedSubmitDraft: {
		title: Schema.String,
		workingDir: Schema.String,
		content: opaque<Content | null>(),
		model: Schema.String,
		bypassEnabled: Schema.Boolean,
		permissionsMode: PermissionsModeNoBypass,
	},
})

const SubmitDraft = Command.make(
	'app/storybook/SubmitDraft',
	{
		args: {
			title: Schema.String,
			workingDir: Schema.String,
			content: opaque<Content | null>(),
			model: Schema.String,
			bypassEnabled: Schema.Boolean,
			permissionsMode: PermissionsModeNoBypass,
		},
	},
	(launch) =>
		Effect.sleep(SUBMIT_DELAY).pipe(Effect.as(DraftLauncherFormWrapperMessage.CompletedSubmitDraft(launch))),
)

const BlurActiveElement = Command.make('app/storybook/BlurActiveElement', {}, () =>
	Effect.sync(() => {
		const activeElement = document.activeElement
		if (activeElement instanceof HTMLElement) {
			activeElement.blur()
		}
	}).pipe(Effect.as(Component.noop)),
)

const isContentEmpty = (content: Content | null): boolean =>
	!content ||
	(typeof content === 'object' &&
		!Array.isArray(content) &&
		content.type === 'doc' &&
		(!content.content ||
			content.content.length === 0 ||
			(content.content.length === 1 && content.content[0]?.type === 'paragraph' && !content.content[0]?.content)))

type WrapperProps = typeof DraftLauncherFormWrapperProps.Type

// The fields a discard puts back to the props' initial values (and the model starts from).
const resetFields = (props: WrapperProps) => ({
	title: props.initialTitle ?? '',
	workingDir: props.initialWorkingDir ?? '',
	content: props.initialContent ?? null,
	model: props.initialModel ?? 'sonnet',
	bypassEnabled: false,
	permissionsMode: 'default' as const,
})

const launchOf = (form: {
	readonly title: string
	readonly workingDir: string
	readonly content: Content | null
	readonly model: string
	readonly bypassEnabled: boolean
	readonly permissionsMode: typeof PermissionsModeNoBypass.Type
}) => ({
	title: form.title,
	workingDir: form.workingDir,
	content: form.content,
	model: form.model,
	bypassEnabled: form.bypassEnabled,
	permissionsMode: form.permissionsMode,
})

const isFormFocusedNow = (): boolean => {
	const activeElement = document.activeElement
	return (
		activeElement?.tagName === 'INPUT' ||
		activeElement?.tagName === 'TEXTAREA' ||
		activeElement?.getAttribute('contenteditable') === 'true'
	)
}

// Draw it as `DraftLauncherFormWrapper(h, { props: { initialTitle?, initialWorkingDir?, initialContent?, initialModel?, ... }, onEmit: { Launched: (data) => msg, Discarded: () => msg } })`.
// React drew a fragment of the form and the dialog: the `contents` box only encloses the form and the dialog's top-layer popup.
export const DraftLauncherFormWrapper = Html.component({
	name: 'DraftLauncherFormWrapper',
	props: DraftLauncherFormWrapperProps,
	model: Schema.Struct({
		title: Schema.String,
		workingDir: Schema.String,
		content: opaque<Content | null>(),
		model: Schema.String,
		bypassEnabled: Schema.Boolean,
		permissionsMode: PermissionsModeNoBypass,
		bypassTimeoutMinutes: Schema.NullOr(Schema.Number),
		bypassDialogOpen: Schema.Boolean,
		isSubmitting: Schema.Boolean,
		updateTaskDir: Schema.Boolean,
	}),
	message: DraftLauncherFormWrapperMessage,
	events: DraftLauncherFormWrapperEvents,
}).make({
	init: ({ props }) => ({
		...resetFields(props),
		bypassTimeoutMinutes: 15,
		bypassDialogOpen: false,
		isSubmitting: false,
		updateTaskDir: props.initialUpdateTaskDir ?? false,
	}),
	update: {
		UpdatedTitle: ($, { title }) => $.evolve({ title }),
		UpdatedWorkingDir: ($, { workingDir }) => $.evolve({ workingDir }),
		UpdatedContent: ($, { content }) => $.evolve({ content }),
		PickedModel: ($, { model }) => $.evolve({ model }),
		ToggledBypass: ($) =>
			$.model.bypassEnabled ? $.evolve({ bypassEnabled: false }) : $.evolve({ bypassDialogOpen: true }),
		PickedPermissionMode: ($, { mode }) => $.evolve({ permissionsMode: mode }),
		ToggledUpdateTaskDir: ($, { checked }) => $.evolve({ updateTaskDir: checked }),
		RequestedSubmit: ($) => $.evolve({ isSubmitting: true }).run(SubmitDraft.make(launchOf($.model))),
		PressedLaunchShortcut: ($) =>
			$.model.isSubmitting || !$.model.workingDir || isContentEmpty($.model.content)
				? $.model
				: $.evolve({ isSubmitting: true }).run(SubmitDraft.make(launchOf($.model))),
		RequestedDiscard: ($) => $.evolve(resetFields($.props)).emit(DraftLauncherFormWrapperEvents.Discarded()),
		PressedDiscardShortcut: ($) => $.evolve(resetFields($.props)).emit(DraftLauncherFormWrapperEvents.Discarded()),
		PressedEscapeInField: ($) => $.run(BlurActiveElement.make({})),
		RequestedCloseBypassDialog: ($) => $.evolve({ bypassDialogOpen: false }),
		// The dialog's `onConfirm(null)`, then its `onOpenChange(false)`.
		ConfirmedBypassDialog: ($) => $.evolve({ bypassTimeoutMinutes: null, bypassEnabled: true }),
		CompletedSubmitDraft: ($, launch) =>
			$.evolve({ isSubmitting: false }).emit(DraftLauncherFormWrapperEvents.Launched(launch)),
	},
	subscriptions: ({ model }) => [
		HtmlSubscription.onDocument(
			'keydown',
			(key) => {
				// Cmd+Enter or Ctrl+Enter launches, even from inside the form.
				if ((key.meta || key.ctrl) && key.key === 'Enter') {
					return !model.isSubmitting && !(!model.workingDir || isContentEmpty(model.content))
						? DraftLauncherFormWrapperMessage.PressedLaunchShortcut()
						: undefined
				}
				const formFocused = isFormFocusedNow()
				// E discards, only when the form is not focused.
				if (key.key === 'e' && !formFocused) {
					return DraftLauncherFormWrapperMessage.PressedDiscardShortcut()
				}
				// Escape blurs the focused field.
				if (key.key === 'Escape' && formFocused && document.activeElement instanceof HTMLElement) {
					return DraftLauncherFormWrapperMessage.PressedEscapeInField()
				}
				return undefined
			},
			{ preventDefault: true },
		),
	],
	view: (h, model) =>
		h.div.class('contents').children(
			DraftLauncherForm(h, {
				props: {
					title: model.title,
					workingDir: model.workingDir,
					content: model.content,
					recentDirectories: h.props.recentDirectories ?? EMPTY_DIRECTORIES,
					model: model.model,
					bypassEnabled: model.bypassEnabled,
					permissionsMode: model.permissionsMode,
					bypassTimeoutMinutes: model.bypassTimeoutMinutes,
					discardable: true,
					isSubmitting: model.isSubmitting,
					submitDisabled:
						!model.workingDir || isContentEmpty(model.content) || (h.props.pendingUploadCount ?? 0) > 0,
					slashCommands: MOCK_SLASH_COMMANDS,
					fileMentionSuggestion: NOOP_FILE_MENTION_SUGGESTION,
					class: 'w-full max-w-2xl h-[500px]',
					pendingUploadCount: h.props.pendingUploadCount ?? 0,
					showUpdateTaskDirCheckbox: h.props.showUpdateTaskDirCheckbox ?? false,
					updateTaskDir: model.updateTaskDir,
					updateTaskDirCheckboxLabel: h.props.updateTaskDirCheckboxLabel,
				},
				// The wrapper gave the form no agent, effort, fast-mode, paste or drop callbacks, and left its selectors uncontrolled.
				onEmit: {
					PickedAgentOption: () => undefined,
					RequestedOpenModelSelector: () => undefined,
					RequestedCloseModelSelector: () => undefined,
					PickedEffort: () => undefined,
					RequestedOpenEffortSelector: () => undefined,
					RequestedCloseEffortSelector: () => undefined,
					ToggledFastMode: () => undefined,
					PastedFiles: () => undefined,
					DroppedFiles: () => undefined,
					CreatedEditor: () => undefined,
					RequestedTitle: ({ title }) => DraftLauncherFormWrapperMessage.UpdatedTitle({ title }),
					RequestedWorkingDir: ({ dir }) =>
						DraftLauncherFormWrapperMessage.UpdatedWorkingDir({ workingDir: dir }),
					RequestedContent: ({ content }) => DraftLauncherFormWrapperMessage.UpdatedContent({ content }),
					PickedModel: ({ model: picked }) => DraftLauncherFormWrapperMessage.PickedModel({ model: picked }),
					ToggledBypass: () => DraftLauncherFormWrapperMessage.ToggledBypass(),
					PickedPermissionMode: ({ mode }) => DraftLauncherFormWrapperMessage.PickedPermissionMode({ mode }),
					RequestedSubmit: () => DraftLauncherFormWrapperMessage.RequestedSubmit(),
					RequestedDiscard: () => DraftLauncherFormWrapperMessage.RequestedDiscard(),
					ToggledUpdateTaskDir: ({ checked }) =>
						DraftLauncherFormWrapperMessage.ToggledUpdateTaskDir({ checked }),
				},
			}),
			BypassPermissionsDialog(h, {
				props: { open: model.bypassDialogOpen },
				onEmit: {
					Confirmed: () => DraftLauncherFormWrapperMessage.ConfirmedBypassDialog(),
					RequestedClose: () => DraftLauncherFormWrapperMessage.RequestedCloseBypassDialog(),
				},
			}),
		),
})
