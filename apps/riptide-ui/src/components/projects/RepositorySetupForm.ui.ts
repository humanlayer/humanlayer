import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { DialogFooter } from '@humanlayer/ui/components/dialog.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'

import { ProjectRepositoryEditor, ProjectRepositoryEditorProps } from './ProjectRepositoryEditor.ui'

const RepositoryDraftSchema = ProjectRepositoryEditorProps.fields.repository

export type RepositoryDraft = {
	path: string | null
	remoteUrl: string
	remotes: Array<{ name: string; url: string }>
	defaultBranch: string
	default: boolean
	copyGlobsText: string
	setupCommand: string
	autoPushBranch: boolean
}

export function repositoryRecipe(draft: RepositoryDraft) {
	return {
		remoteUrl: draft.remoteUrl,
		defaultBranch: draft.defaultBranch.trim(),
		default: draft.default,
		autoPushBranch: draft.autoPushBranch,
		copyGlobs: draft.copyGlobsText
			.split('\n')
			.map((glob) => glob.trim())
			.filter(Boolean),
		setupCommand: draft.setupCommand.trim() ? draft.setupCommand : undefined,
	}
}

type Save = (draft: RepositoryDraft) => Promise<void>

export const RepositorySetupFormProps = Schema.Struct({
	// A seed, read once when the form mounts.
	initial: RepositoryDraftSchema,
	// The caller's save, awaited: its rejection shows the failure text and keeps the edits.
	onSave: opaque<Save>(),
	// `onBack` was passed: the Back button is drawn.
	hasBack: Schema.Boolean,
	// Scope of the dialog hosting this form, so Mod+Enter only fires while that dialog owns the keyboard.
	hotkeyScope: Schema.String,
	disabled: Schema.optional(Schema.Boolean),
	adding: Schema.optional(Schema.Boolean),
})

// The React callbacks: `onCancel`, `onBack` and `onBusyChange(busy)`.
export const RepositorySetupFormEvents = UiSchema.TaggedEnum({
	RequestedCancel: {},
	RequestedBack: {},
	ChangedBusy: { busy: Schema.Boolean },
})

export const RepositorySetupFormMessage = UiSchema.TaggedEnum({
	ChangedRemoteUrl: { url: Schema.String },
	ChangedDefaultBranch: { value: Schema.String },
	ChangedAutoPushBranch: { checked: Schema.Boolean },
	ChangedCopyGlobsText: { value: Schema.String },
	ChangedSetupCommand: { value: Schema.String },
	RequestedMakeDefault: {},
	SubmittedForm: {},
	PressedSubmitHotkey: {},
	ClickedBack: {},
	ClickedCancel: {},
	SucceededSaveRepository: {},
	FailedSaveRepository: {},
})

export const SaveRepository = Command.make(
	'app/projects/SaveRepository',
	{ args: { save: opaque<Save>(), draft: RepositoryDraftSchema } },
	({ save, draft }) =>
		// SAFETY: the draft is plain data that only differs from RepositoryDraft by Schema's `readonly`.
		Effect.tryPromise(() => save(draft as RepositoryDraft)).pipe(
			Effect.match({
				onSuccess: () => RepositorySetupFormMessage.SucceededSaveRepository(),
				onFailure: () => RepositorySetupFormMessage.FailedSaveRepository(),
			}),
		),
)

const RepositorySetupFormDef = Html.component({
	name: 'RepositorySetupForm',
	props: RepositorySetupFormProps,
	model: Schema.Struct({
		draft: RepositoryDraftSchema,
		busy: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
		// react-hook-form's `setError('repositories.0.defaultBranch')`: shown until the field changes or the next submit.
		defaultBranchError: Schema.NullOr(Schema.String),
	}),
	message: RepositorySetupFormMessage,
	events: RepositorySetupFormEvents,
	restore: false,
})

const submit = RepositorySetupFormDef.update(($) => {
	if ($.model.busy || $.props.disabled === true) {
		return $.model
	}
	const draft = $.model.draft
	if (!draft.defaultBranch.trim()) {
		return $.evolve({ defaultBranchError: 'Default branch is required' })
	}
	return $.evolve({ busy: true, error: null, defaultBranchError: null })
		.emit(RepositorySetupFormEvents.ChangedBusy({ busy: true }))
		.run(SaveRepository.make({ save: $.props.onSave, draft }))
})

// Shared dialog body; creation keeps the editor's compact layout.
// `RepositorySetupForm(h, { props: { initial, onSave, hasBack, hotkeyScope, disabled?, adding? }, onEmit: { RequestedCancel, RequestedBack, ChangedBusy: ({ busy }) } })`.
export const RepositorySetupForm = RepositorySetupFormDef.make({
	init: ($) => ({ draft: $.props.initial, busy: false, error: null, defaultBranchError: null }),
	update: {
		ChangedRemoteUrl: ($, { url }) => $.evolve({ draft: (draft) => ({ ...draft, remoteUrl: url }) }),
		ChangedDefaultBranch: ($, { value }) =>
			$.evolve({ draft: (draft) => ({ ...draft, defaultBranch: value }), defaultBranchError: null }),
		ChangedAutoPushBranch: ($, { checked }) =>
			$.evolve({ draft: (draft) => ({ ...draft, autoPushBranch: checked }) }),
		ChangedCopyGlobsText: ($, { value }) => $.evolve({ draft: (draft) => ({ ...draft, copyGlobsText: value }) }),
		ChangedSetupCommand: ($, { value }) => $.evolve({ draft: (draft) => ({ ...draft, setupCommand: value }) }),
		RequestedMakeDefault: ($) => $.evolve({ draft: (draft) => ({ ...draft, default: true }) }),
		SubmittedForm: submit,
		PressedSubmitHotkey: submit,
		ClickedBack: ($) => $.emit(RepositorySetupFormEvents.RequestedBack()),
		ClickedCancel: ($) => $.emit(RepositorySetupFormEvents.RequestedCancel()),
		SucceededSaveRepository: ($) =>
			$.evolve({ busy: false }).emit(RepositorySetupFormEvents.ChangedBusy({ busy: false })),
		FailedSaveRepository: ($) =>
			$.evolve({
				busy: false,
				error: 'Failed to save repository. Your edits are retained; please try again.',
			}).emit(RepositorySetupFormEvents.ChangedBusy({ busy: false })),
	},
	subscriptions: ({ props, model }) => [
		!model.busy &&
			props.disabled !== true &&
			Subscription.make('submit-hotkey', [props.hotkeyScope], ([scope]) =>
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					enableOnContentEditable: true,
					scopes: [scope],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => RepositorySetupFormMessage.PressedSubmitHotkey())),
			),
	],
	view: (h, model) => {
		const { hasBack, disabled = false, adding = false } = h.props
		const { draft, busy, error, defaultBranchError } = model

		return h.form
			.class('flex min-h-0 flex-col overflow-hidden')
			.on('submit', RepositorySetupFormMessage.SubmittedForm(), { preventDefault: true })
			.children(
				h.div.class('min-h-0 space-y-4 overflow-y-auto px-6 py-4').children(
					ProjectRepositoryEditor(h, {
						props: {
							index: 0,
							repository: draft,
							errors: { defaultBranch: defaultBranchError ?? undefined },
							removable: false,
							disabled: disabled || busy,
							roomy: true,
						},
						onEmit: {
							RequestedMakeDefault: () => RepositorySetupFormMessage.RequestedMakeDefault(),
							RequestedRemove: () => undefined,
							ChangedRemoteUrl: ({ url }) => RepositorySetupFormMessage.ChangedRemoteUrl({ url }),
							ChangedDefaultBranch: ({ value }) =>
								RepositorySetupFormMessage.ChangedDefaultBranch({ value }),
							ChangedAutoPushBranch: ({ checked }) =>
								RepositorySetupFormMessage.ChangedAutoPushBranch({ checked }),
							ChangedCopyGlobsText: ({ value }) =>
								RepositorySetupFormMessage.ChangedCopyGlobsText({ value }),
							ChangedSetupCommand: ({ value }) =>
								RepositorySetupFormMessage.ChangedSetupCommand({ value }),
							BlurredField: () => undefined,
						},
					}),
					h.p
						.class('text-xs text-muted-foreground')
						.children(
							'One glob per line, relative to the source repository. Setup runs after copying files. Use a command that finishes, not a long-running server.',
						),
					h.p
						.class('text-xs text-muted-foreground')
						.children(
							"Local source folders are separate user/host settings. Manage them through the project's local paths action.",
						),
					error ? h.p.attr('role', 'alert').class('text-sm text-destructive').children(error) : undefined,
				),
				DialogFooter(h, { class: 'shrink-0 border-t px-6 py-4' }).children(
					hasBack
						? Button(h, { type: 'button', variant: 'ghost' })
								.disabled(busy)
								.on('click', RepositorySetupFormMessage.ClickedBack())
								.children('Back')
						: undefined,
					Button(h, { type: 'button', variant: 'secondary' })
						.disabled(busy)
						.on('click', RepositorySetupFormMessage.ClickedCancel())
						.children('Cancel'),
					Button(h, { type: 'submit' })
						.disabled(busy || disabled)
						.children(busy ? 'Saving…' : adding ? 'Add repository' : 'Save setup'),
				),
			)
	},
})
