import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Field, FieldDescription, FieldError, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import type { UseFormReturn } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'

export const NameSlugSectionProps = Schema.Struct({
	// Display values (derived from ticket or AI generation in parent)
	displayName: Schema.String,
	displaySlug: Schema.String,
	// Name generation state (from useTitleAutoGenerate in parent)
	isGeneratingTitle: Schema.Boolean,
})

const NameSlugSectionModel = Schema.Struct({
	hasForm: Schema.Boolean,
	name: Schema.String,
	slug: Schema.String,
	nameError: Schema.UndefinedOr(Schema.String),
	isSubmitting: Schema.Boolean,
})

const NameSlugSectionMessage = UiSchema.TaggedEnum({
	ChangedForm: {
		hasForm: Schema.Boolean,
		name: Schema.String,
		slug: Schema.String,
		nameError: Schema.UndefinedOr(Schema.String),
	},
	ChangedSubmitting: { isSubmitting: Schema.Boolean },
	UpdatedName: { value: Schema.String },
	UpdatedSlug: { value: Schema.String },
})

interface FormSnapshot {
	readonly hasForm: boolean
	readonly name: string
	readonly slug: string
	readonly nameError: string | undefined
}

const NO_FORM: FormSnapshot = { hasForm: false, name: '', slug: '', nameError: undefined }

// `useWatch` on `name` and `slug`, and the name error from the form state.
const readSnapshot = (form: UseFormReturn<NewTaskFormV2Input> | null): FormSnapshot =>
	form === null
		? NO_FORM
		: {
				hasForm: true,
				name: form.getValues('name'),
				slug: form.getValues('slug'),
				nameError: form.getFieldState('name').error?.message,
			}

// The form is set into the store on mount and cleared on unmount; its values and errors are watched for as long as it is there.
const formStream = (form: UseFormReturn<NewTaskFormV2Input> | null): Stream.Stream<FormSnapshot> =>
	form === null
		? Stream.make(NO_FORM)
		: storeStream({
				subscribe: (changed) =>
					form.subscribe({ formState: { values: true, errors: true }, callback: changed }),
				read: () => readSnapshot(form),
			})

// `form?.setValue('name', value, { shouldValidate: true })` and `setNameManuallyEdited(true)`.
const ChangeName = Command.make('app/new-task-form/ChangeName', { args: { value: Schema.String } }, ({ value }) =>
	Effect.sync(() => {
		const { form, setNameManuallyEdited } = useNewTaskFormStore.getState()
		form?.setValue('name', value, { shouldValidate: true })
		setNameManuallyEdited(true)
		return Component.noop
	}),
)

// `form?.setValue('slug', value)` and `setSlugManuallyEdited(true)`.
const ChangeSlug = Command.make('app/new-task-form/ChangeSlug', { args: { value: Schema.String } }, ({ value }) =>
	Effect.sync(() => {
		const { form, setSlugManuallyEdited } = useNewTaskFormStore.getState()
		form?.setValue('slug', value)
		setSlugManuallyEdited(true)
		return Component.noop
	}),
)

// The name and slug fields of the new task form. Draws a `contents` box around the two fields, which React drew as a fragment.
export const NameSlugSection = Html.component({
	name: 'NameSlugSection',
	props: NameSlugSectionProps,
	model: NameSlugSectionModel,
	message: NameSlugSectionMessage,
}).make({
	init: () => {
		const state = useNewTaskFormStore.getState()
		return { ...readSnapshot(state.form), isSubmitting: state.submitState.isSubmitting }
	},
	update: {
		ChangedForm: ($, snapshot) => $.evolve(snapshot),
		ChangedSubmitting: ($, { isSubmitting }) => $.evolve({ isSubmitting }),
		UpdatedName: ($, { value }) => $.evolve({ name: value }).run(ChangeName.make({ value })),
		UpdatedSlug: ($, { value }) => $.evolve({ slug: value }).run(ChangeSlug.make({ value })),
	},
	subscriptions: () => [
		Subscription.make(
			'new-task-form',
			zustandStream(useNewTaskFormStore, (state) => state.form).pipe(
				Stream.switchMap(formStream),
				Stream.map((snapshot) => NameSlugSectionMessage.ChangedForm(snapshot)),
			),
		),
		Subscription.make(
			'new-task-form-submitting',
			zustandStream(useNewTaskFormStore, (state) => state.submitState.isSubmitting).pipe(
				Stream.map((isSubmitting) => NameSlugSectionMessage.ChangedSubmitting({ isSubmitting })),
			),
		),
	],
	view: (h, model) => {
		const { displayName, displaySlug, isGeneratingTitle } = h.props
		if (!model.hasForm) {
			return h.text('')
		}
		// Use display values for the inputs (they may be derived from ticket or AI)
		const effectiveName = displayName || model.name || ''
		const effectiveSlug = displaySlug || model.slug || ''

		return h.div.class('contents').children(
			Field(h)
				.attr('data-invalid', String(!!model.nameError))
				.children(
					FieldLabel(h).children('Name'),
					h.div.class('relative').children(
						Input(h)
							.value(effectiveName)
							.on('input', ({ value }) => NameSlugSectionMessage.UpdatedName({ value }))
							.attr('placeholder', 'Task name...')
							.disabled(model.isSubmitting),
						isGeneratingTitle &&
							SyncGridAnimation(h, {
								variant: 'snake',
								size: 'sm',
								speed: 120,
								class: 'absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground',
							}),
					),
					model.nameError && FieldError(h, { errors: [{ message: model.nameError }] }),
				),
			Field(h).children(
				FieldLabel(h).children('Slug'),
				Input(h, { class: 'font-mono' })
					.value(effectiveSlug)
					.on('input', ({ value }) => NameSlugSectionMessage.UpdatedSlug({ value }))
					.attr('placeholder', 'task-slug')
					.disabled(model.isSubmitting),
				FieldDescription(h).children('URL-friendly identifier (auto-generated from name)'),
			),
		)
	},
})
