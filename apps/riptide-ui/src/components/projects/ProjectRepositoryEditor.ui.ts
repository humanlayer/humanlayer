import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { normalizeRepositoryIdentity } from '@humanlayer/schemas/effect/project-workspace'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import { Field, FieldError } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { Textarea } from '@humanlayer/ui/components/textarea.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { Star, Trash2 } from 'lucide'

const RepositoryField = Schema.Literals([
	'remoteUrl',
	'defaultBranch',
	'autoPushBranch',
	'copyGlobsText',
	'setupCommand',
])

// One repository's form values, as `useWatch` read them, and the message of each field's error (absent when valid).
export const ProjectRepositoryEditorProps = Schema.Struct({
	// The form array index: it names the fields (`repositories.<index>.defaultBranch`).
	index: Schema.Number,
	repository: Schema.Struct({
		path: Schema.NullOr(Schema.String),
		remoteUrl: Schema.String,
		remotes: Schema.Array(Schema.Struct({ name: Schema.String, url: Schema.String })),
		defaultBranch: Schema.String,
		default: Schema.Boolean,
		copyGlobsText: Schema.String,
		setupCommand: Schema.String,
		autoPushBranch: Schema.Boolean,
	}),
	errors: Schema.Struct({
		remoteUrl: Schema.optional(Schema.String),
		defaultBranch: Schema.optional(Schema.String),
		autoPushBranch: Schema.optional(Schema.String),
		copyGlobsText: Schema.optional(Schema.String),
		setupCommand: Schema.optional(Schema.String),
	}),
	// `onRemove` was passed: the remove button is drawn.
	removable: Schema.Boolean,
	disabled: Schema.Boolean,
	roomy: Schema.optional(Schema.Boolean),
})

export const ProjectRepositoryEditorEvents = UiSchema.TaggedEnum({
	RequestedMakeDefault: {},
	RequestedRemove: {},
	ChangedRemoteUrl: { url: Schema.String },
	ChangedDefaultBranch: { value: Schema.String },
	ChangedAutoPushBranch: { checked: Schema.Boolean },
	ChangedCopyGlobsText: { value: Schema.String },
	ChangedSetupCommand: { value: Schema.String },
	// react-hook-form's `field.onBlur`: the field was touched.
	BlurredField: { field: RepositoryField },
})

const ProjectRepositoryEditorMessage = UiSchema.TaggedEnum({
	ClickedMakeDefault: {},
	ClickedRemove: {},
	PickedRemote: { name: Schema.String },
	UpdatedDefaultBranch: { value: Schema.String },
	ToggledAutoPushBranch: { checked: Schema.Boolean },
	UpdatedCopyGlobsText: { value: Schema.String },
	UpdatedSetupCommand: { value: Schema.String },
	BlurredField: { field: RepositoryField },
})

export const ProjectRepositoryEditor = Html.component({
	name: 'ProjectRepositoryEditor',
	props: ProjectRepositoryEditorProps,
	model: Schema.Struct({ remoteNameOverride: Schema.NullOr(Schema.String) }),
	message: ProjectRepositoryEditorMessage,
	events: ProjectRepositoryEditorEvents,
}).make({
	init: () => ({ remoteNameOverride: null }),
	update: {
		ClickedMakeDefault: ($) => $.emit(ProjectRepositoryEditorEvents.RequestedMakeDefault()),
		ClickedRemove: ($) => $.emit(ProjectRepositoryEditorEvents.RequestedRemove()),
		PickedRemote: ($, { name }) => {
			const remote = $.props.repository.remotes.find((entry) => entry.name === name)
			if (remote === undefined) {
				return $.model
			}
			return $.evolve({ remoteNameOverride: name }).emit(
				ProjectRepositoryEditorEvents.ChangedRemoteUrl({ url: remote.url }),
			)
		},
		UpdatedDefaultBranch: ($, { value }) => $.emit(ProjectRepositoryEditorEvents.ChangedDefaultBranch({ value })),
		ToggledAutoPushBranch: ($, { checked }) =>
			$.emit(ProjectRepositoryEditorEvents.ChangedAutoPushBranch({ checked })),
		UpdatedCopyGlobsText: ($, { value }) => $.emit(ProjectRepositoryEditorEvents.ChangedCopyGlobsText({ value })),
		UpdatedSetupCommand: ($, { value }) => $.emit(ProjectRepositoryEditorEvents.ChangedSetupCommand({ value })),
		BlurredField: ($, { field }) => $.emit(ProjectRepositoryEditorEvents.BlurredField({ field })),
	},
	view: (h, model) => {
		const { index, repository, errors, removable, disabled, roomy = false } = h.props
		const isDefault = repository.default
		const selectedRemote =
			repository.remotes.find(
				(remote) => remote.name === model.remoteNameOverride && remote.url === repository.remoteUrl,
			) ??
			repository.remotes.find((remote) => remote.name === 'origin' && remote.url === repository.remoteUrl) ??
			repository.remotes.find((remote) => remote.url === repository.remoteUrl)
		const label =
			normalizeRepositoryIdentity(repository.remoteUrl)?.split('/').slice(1).join('/') ?? repository.remoteUrl
		const fieldName = (field: typeof RepositoryField.Type) => `repositories.${index}.${field}`
		const errorOf = (message: string | undefined) =>
			FieldError(h, { errors: [message === undefined ? undefined : { message }] })
		const invalid = (message: string | undefined) => String(message !== undefined)
		const textareaClass = roomy
			? 'min-h-40 font-mono text-xs leading-6'
			: 'min-h-7 max-h-32 px-2 py-1 text-xs md:text-xs leading-5'

		return h.fieldset
			.attr('aria-label', `Settings for ${label}`)
			.disabled(disabled)
			.class('min-w-0 space-y-2 border border-border/50 px-3 py-2')
			.children(
				h.div.class('flex min-w-0 items-center gap-2').children(
					h.span
						.class('min-w-0 truncate text-sm font-medium')
						.attr('title', repository.remoteUrl)
						.children(label),
					repository.path
						? h.span
								.class('min-w-0 flex-1 truncate text-xs text-muted-foreground')
								.attr('title', repository.path)
								.children('Found on disk: ', repository.path)
						: undefined,
					Button(h, {
						type: 'button',
						size: 'xs',
						variant: isDefault ? 'secondary' : 'ghost',
						class: 'ml-auto normal-case tracking-normal',
					})
						.attrs({
							'aria-pressed': String(isDefault),
							'aria-label': `Use ${label} as default repository`,
							title: 'Sessions start in the default repository',
						})
						.disabled(disabled)
						.on('click', ProjectRepositoryEditorMessage.ClickedMakeDefault())
						.children(
							Icon(h, 'Star', Star, { class: isDefault ? 'size-3 fill-current' : 'size-3' }),
							isDefault ? 'Default' : 'Make default',
						),
					removable
						? Button(h, { type: 'button', size: 'icon', variant: 'destructive', class: 'size-6' })
								.attr('aria-label', `Remove ${label}`)
								.disabled(disabled)
								.on('click', ProjectRepositoryEditorMessage.ClickedRemove())
								.children(Icon(h, 'Trash2', Trash2, { class: 'size-3.5' }))
						: undefined,
				),
				h.div.class('flex flex-wrap items-end gap-x-4 gap-y-2').children(
					Field(h, {
						class:
							repository.remotes.length > 1 || errors.remoteUrl !== undefined ? 'w-36 gap-1' : 'hidden',
					})
						.attr('data-invalid', invalid(errors.remoteUrl))
						.children(
							repository.remotes.length > 1
								? Select(h, {
										props: {
											items: repository.remotes.map((remote) => ({
												value: remote.name,
												label: remote.name,
											})),
											value: selectedRemote?.name,
											disabled,
										},
										onEmit: {
											RequestedOpen: () => undefined,
											RequestedClose: () => undefined,
											Picked: ({ value }) =>
												ProjectRepositoryEditorMessage.PickedRemote({ name: value }),
										},
										view: (select) =>
											h.label
												.class('flex w-36 min-w-0 flex-col gap-1 text-xs text-muted-foreground')
												.children(
													h.span.children('Remote'),
													SelectContent(h, select, {
														class: 'rounded-none',
														children: repository.remotes.map((remote) =>
															SelectItem(h, select, {
																value: remote.name,
																class: 'rounded-none py-1 text-xs',
																children: [`${remote.name}: ${remote.url}`],
															}).attr('title', remote.url),
														),
													}),
													SelectTrigger(h, select, {
														size: 'sm',
														class: 'data-[size=sm]:h-7 w-full rounded-none px-2 py-1 text-xs',
														children: [SelectValue(h, select)],
													})
														.attrs({
															'aria-invalid': invalid(errors.remoteUrl),
															'aria-label': `Remote for ${label}`,
															title: repository.remoteUrl,
														})
														.on(
															'blur',
															ProjectRepositoryEditorMessage.BlurredField({
																field: 'remoteUrl',
															}),
														),
												),
									})
								: undefined,
							errorOf(errors.remoteUrl),
						),
					Field(h, { class: 'w-36 gap-1' })
						.attr('data-invalid', invalid(errors.defaultBranch))
						.children(
							h.label.class('flex w-36 min-w-0 flex-col gap-1 text-xs text-muted-foreground').children(
								h.span.children('Default branch'),
								Input(h, { class: 'h-7 px-2 py-1 text-xs md:text-xs' })
									.attrs({
										'aria-label': `Default branch for ${label}`,
										name: fieldName('defaultBranch'),
										'aria-invalid': invalid(errors.defaultBranch),
									})
									.value(repository.defaultBranch)
									.on('input', ({ value }) =>
										ProjectRepositoryEditorMessage.UpdatedDefaultBranch({ value }),
									)
									.on(
										'blur',
										ProjectRepositoryEditorMessage.BlurredField({ field: 'defaultBranch' }),
									),
							),
							errorOf(errors.defaultBranch),
						),
					Field(h, { class: 'w-auto gap-1' })
						.attr('data-invalid', invalid(errors.autoPushBranch))
						.children(
							h.label.class('flex min-h-7 items-center gap-2 text-xs text-muted-foreground').children(
								Checkbox(h, {
									key: 'auto-push-branch',
									name: fieldName('autoPushBranch'),
									checked: repository.autoPushBranch,
									disabled,
									onCheckedChange: (checked) =>
										ProjectRepositoryEditorMessage.ToggledAutoPushBranch({ checked }),
									onBlur: () =>
										ProjectRepositoryEditorMessage.BlurredField({ field: 'autoPushBranch' }),
								}),
								' Push branches to remote when creating a task',
							),
							errorOf(errors.autoPushBranch),
						),
				),
				h.div.class(roomy ? 'grid gap-5' : 'grid gap-3 sm:grid-cols-2').children(
					Field(h, { class: 'gap-1' })
						.attr('data-invalid', invalid(errors.copyGlobsText))
						.children(
							h.label.class('min-w-0 space-y-1 text-xs text-muted-foreground').children(
								'Files to copy (globs)',
								Textarea(h, { class: textareaClass })
									.attrs({
										'aria-label': `Copy globs for ${label}`,
										rows: String(roomy ? 8 : 1),
										placeholder: 'e.g. .env.local (one glob per line)',
										title: 'One pattern per line, relative to the source repository.',
										name: fieldName('copyGlobsText'),
										'aria-invalid': invalid(errors.copyGlobsText),
									})
									.value(repository.copyGlobsText)
									.on('input', ({ value }) =>
										ProjectRepositoryEditorMessage.UpdatedCopyGlobsText({ value }),
									)
									.on(
										'blur',
										ProjectRepositoryEditorMessage.BlurredField({ field: 'copyGlobsText' }),
									),
							),
							errorOf(errors.copyGlobsText),
						),
					Field(h, { class: 'gap-1' })
						.attr('data-invalid', invalid(errors.setupCommand))
						.children(
							h.label.class('min-w-0 space-y-1 text-xs text-muted-foreground').children(
								'Setup command',
								Textarea(h, { class: textareaClass })
									.attrs({
										'aria-label': `Setup command for ${label}`,
										rows: String(roomy ? 10 : 1),
										title: "Runs in this repository's new workspace after copying files.",
										placeholder: 'e.g. bun install',
										name: fieldName('setupCommand'),
										'aria-invalid': invalid(errors.setupCommand),
									})
									.value(repository.setupCommand)
									.on('input', ({ value }) =>
										ProjectRepositoryEditorMessage.UpdatedSetupCommand({ value }),
									)
									.on('blur', ProjectRepositoryEditorMessage.BlurredField({ field: 'setupCommand' })),
							),
							errorOf(errors.setupCommand),
						),
				),
			)
	},
})
