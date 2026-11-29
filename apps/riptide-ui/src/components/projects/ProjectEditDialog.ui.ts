import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@humanlayer/ui/components/dialog.ui'
import { Field, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]

export const ProjectEditDialogProps = Schema.Struct({
	// A seed for the fields, read once when the dialog mounts.
	project: opaque<Project>(),
	// Awaited after the update succeeds, to refresh the project list.
	onSaved: opaque<() => Promise<void>>(),
})

export const ProjectEditDialogEvents = UiSchema.TaggedEnum({
	// `onClose()`: after a save, or the dialog was dismissed.
	Closed: {},
})

const ProjectEditDialogMessage = UiSchema.TaggedEnum({
	UpdatedName: { value: Schema.String },
	UpdatedDescription: { value: Schema.String },
	ToggledVisibleToOrganization: { checked: Schema.Boolean },
	ClickedSave: {},
	ClickedCancel: {},
	PressedSaveHotkey: {},
	PressedEscapeHotkey: {},
	RequestedCloseDialog: {},
	SucceededUpdateProject: {},
	FailedUpdateProject: {},
	SucceededRefreshProjects: {},
	FailedRefreshProjects: {},
})

const UpdateProject = Command.make(
	'app/projects/UpdateProject',
	{
		args: {
			projectId: Schema.String,
			name: Schema.String,
			description: Schema.NullOr(Schema.String),
			private: Schema.Boolean,
		},
	},
	(variables) =>
		mutate(readApi().queryClient.projects.v2.update.mutationOptions(), variables).pipe(
			Effect.match({
				onSuccess: () => ProjectEditDialogMessage.SucceededUpdateProject(),
				onFailure: () => ProjectEditDialogMessage.FailedUpdateProject(),
			}),
		),
)

const RefreshProjects = Command.make(
	'app/projects/RefreshProjectsAfterUpdate',
	{ args: { onSaved: opaque<() => Promise<void>>() } },
	({ onSaved }) =>
		Effect.tryPromise(() => onSaved()).pipe(
			Effect.matchEffect({
				onSuccess: () =>
					Effect.sync(() => {
						toast.success('Project updated')
						return ProjectEditDialogMessage.SucceededRefreshProjects()
					}),
				onFailure: () =>
					Effect.sync(() => {
						toast.error('Failed to update project')
						return ProjectEditDialogMessage.FailedRefreshProjects()
					}),
			}),
		),
)

const NotifyUpdateFailed = Command.make('app/projects/NotifyUpdateFailed', {}, () =>
	Effect.sync(() => {
		toast.error('Failed to update project')
	}).pipe(Effect.as(Component.noop)),
)

// Radix's focus scope selected the text of the field it focused when the dialog opened; the kit focuses it without selecting.
const SelectOnOpen = Mount.make('SelectNameOnOpen', {}, (node: HTMLInputElement) =>
	Effect.gen(function* () {
		for (let attempt = 0; attempt < 10; attempt += 1) {
			if (node.ownerDocument.activeElement === node) {
				node.select()
				break
			}
			yield* Effect.sleep('20 millis')
		}
		return Component.noop
	}),
)

const isMac = () => typeof navigator !== 'undefined' && navigator.platform.includes('Mac')

const ProjectEditDialogDef = Html.component({
	name: 'ProjectEditDialog',
	props: ProjectEditDialogProps,
	model: Schema.Struct({
		name: Schema.String,
		description: Schema.String,
		visibleToOrganization: Schema.Boolean,
		// `updateMutation.isPending`: the update request is in flight.
		saving: Schema.Boolean,
	}),
	message: ProjectEditDialogMessage,
	events: ProjectEditDialogEvents,
})

const save = ProjectEditDialogDef.update(($) => {
	const { name, description, visibleToOrganization, saving } = $.model
	if (saving || !name.trim()) {
		return $.model
	}
	return $.evolve({ saving: true }).run(
		UpdateProject.make({
			projectId: $.props.project.id,
			name: name.trim(),
			description: description.trim() || null,
			private: !visibleToOrganization,
		}),
	)
})

const cancel = ProjectEditDialogDef.update(($) => $.emit(ProjectEditDialogEvents.Closed()))

export const ProjectEditDialog = ProjectEditDialogDef.make({
	init: ($) => ({
		name: $.props.project.name,
		description: $.props.project.description ?? '',
		visibleToOrganization: !$.props.project.private,
		saving: false,
	}),
	update: {
		UpdatedName: ($, { value }) => $.evolve({ name: value }),
		UpdatedDescription: ($, { value }) => $.evolve({ description: value }),
		ToggledVisibleToOrganization: ($, { checked }) => $.evolve({ visibleToOrganization: checked }),
		ClickedSave: save,
		PressedSaveHotkey: save,
		ClickedCancel: cancel,
		PressedEscapeHotkey: cancel,
		RequestedCloseDialog: cancel,
		SucceededUpdateProject: ($) =>
			$.evolve({ saving: false }).run(RefreshProjects.make({ onSaved: $.props.onSaved })),
		FailedUpdateProject: ($) => $.evolve({ saving: false }).run(NotifyUpdateFailed.make({})),
		SucceededRefreshProjects: ($) => $.emit(ProjectEditDialogEvents.Closed()),
		FailedRefreshProjects: ($) => $.model,
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'scope',
			hotkeyScopeStream({
				scope: HOTKEY_SCOPES.PROJECT_EDIT_DIALOG,
				rootScopeDisabled: true,
				componentName: 'ProjectEditDialog',
			}),
		),
		!model.saving &&
			model.name.trim().length > 0 &&
			Subscription.make(
				'hotkey:save',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					enableOnContentEditable: true,
					scopes: [HOTKEY_SCOPES.PROJECT_EDIT_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => ProjectEditDialogMessage.PressedSaveHotkey())),
			),
		!model.saving &&
			Subscription.make(
				'hotkey:escape',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					enableOnContentEditable: true,
					scopes: [HOTKEY_SCOPES.PROJECT_EDIT_DIALOG],
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => ProjectEditDialogMessage.PressedEscapeHotkey())),
			),
	],
	view: (h, model) => {
		const { name, description, visibleToOrganization, saving } = model
		const canSave = !saving && name.trim().length > 0
		return Dialog(h, {
			props: { open: true },
			onEmit: {
				// Radix's onEscapeKeyDown and onPointerDownOutside were prevented: only the close button closes the dialog.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press'
						? undefined
						: ProjectEditDialogMessage.RequestedCloseDialog(),
				RequestedOpen: () => undefined,
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					children: [
						DialogHeader(h).children(DialogTitle(h, dialog).children('Edit project')),
						h.div.class('space-y-4').children(
							h.div.class('space-y-1.5').children(
								Label(h).attr('for', 'edit-project-name').children('Name'),
								Input(h)
									.attr('id', 'edit-project-name')
									.onMount(SelectOnOpen())
									.value(name)
									.on('input', ({ value }) => ProjectEditDialogMessage.UpdatedName({ value })),
							),
							h.div.class('space-y-1.5').children(
								Label(h).attr('for', 'edit-project-description').children('Description'),
								Input(h)
									.attr('id', 'edit-project-description')
									.value(description)
									.on('input', ({ value }) => ProjectEditDialogMessage.UpdatedDescription({ value }))
									.attr('placeholder', 'What is this project for?'),
							),
							Field(h, { orientation: 'horizontal', class: 'w-auto gap-2' }).children(
								Checkbox(h, {
									key: 'visible',
									id: 'edit-project-visible',
									checked: visibleToOrganization,
									onCheckedChange: (checked) =>
										ProjectEditDialogMessage.ToggledVisibleToOrganization({ checked }),
									disabled: saving,
								}),
								FieldLabel(h, { class: 'cursor-pointer text-muted-foreground' })
									.attr('for', 'edit-project-visible')
									.children('Visible to the rest of your organization'),
							),
						),
						DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
							Button(h, { variant: 'secondary' })
								.disabled(saving)
								.on('click', () => ProjectEditDialogMessage.ClickedCancel())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h)
								.disabled(!canSave)
								.on('click', () => ProjectEditDialogMessage.ClickedSave())
								.children(
									saving ? 'Saving…' : 'Save',
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(
										isMac() ? '⌘+Enter' : 'Ctrl+Enter',
									),
								),
						),
					],
				}) ?? h.text(''),
		})
	},
})
