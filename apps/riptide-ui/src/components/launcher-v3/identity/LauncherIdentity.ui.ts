import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema } from 'effect'
import { Pencil } from 'lucide'

const INPUT_TEXT_CLASS = 'font-mono text-sm'
const INPUT_CLASS = `w-full min-w-0 border-0 bg-transparent p-0 outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${INPUT_TEXT_CLASS}`

export const LauncherIdentityProps = Schema.Struct({
	title: Schema.String,
	slug: Schema.String,
	generating: Schema.Boolean,
	disabled: Schema.optional(Schema.Boolean),
})

export const LauncherIdentityModel = Schema.Struct({
	editing: Schema.NullOr(Schema.Literals(['title', 'slug'])),
})

export const LauncherIdentityMessage = UiSchema.TaggedEnum({
	ClickedEditTitle: {},
	ClickedEditSlug: {},
	UpdatedTitleInput: { value: Schema.String },
	UpdatedSlugInput: { value: Schema.String },
	BlurredTitleInput: {},
	BlurredSlugInput: {},
})

export const LauncherIdentityEvents = UiSchema.TaggedEnum({
	UpdatedTitle: { value: Schema.String },
	BlurredTitle: {},
	UpdatedSlug: { value: Schema.String },
	BlurredSlug: {},
})

// React's `autoFocus`, `onFocus={select}` and the Enter / Escape `blur()` of the field's keydown handler: handlers get no node, so the mount does them.
const EditIdentityField = Mount.make('EditIdentityField', {}, (node: HTMLInputElement) =>
	Effect.sync(() => {
		node.addEventListener('keydown', (event) => {
			if (event.key === 'Enter' || event.key === 'Escape') {
				node.blur()
			}
		})
		node.focus()
		node.select()
		return Component.noop
	}),
)

/**
 * Text input that grows with its value. An invisible mirror span sets the
 * width (field-sizing: content is not available in WebKit), so the edit state
 * occupies the same footprint as the read state it replaces.
 */
const IdentityInput = <Msg>(
	h: Html.H<Msg>,
	input: { readonly class?: string | undefined; readonly value: string; readonly placeholder: string },
) =>
	h.input
		.class(cn('col-start-1 row-start-1', INPUT_CLASS, input.class))
		.value(input.value)
		.attr('placeholder', input.placeholder)
		.forward((field) =>
			h.span.class('inline-grid max-w-full min-w-0').children(
				h.span
					.attr('aria-hidden', 'true')
					.class(cn('invisible col-start-1 row-start-1 overflow-hidden whitespace-pre', INPUT_TEXT_CLASS))
					.children(input.value || input.placeholder),
				field,
			),
		)

const GeneratingIdentitySpinner = <Msg>(h: Html.H<Msg>) =>
	h.span
		.attrs({ role: 'status', 'aria-label': 'Generating title and slug' })
		.class('ml-auto flex shrink-0 items-center')
		.children(
			SyncGridAnimation(h, {
				variant: 'ring',
				synchronized: true,
				size: 'sm',
				class: 'text-[var(--terminal-success)]',
			}),
		)

/**
 * Inline task identity: the generated or manual title and dimmed slug on one
 * line, each clickable to edit in place. Hidden until a value or generation
 * feedback exists.
 */
export const LauncherIdentity = Html.component({
	name: 'LauncherIdentity',
	props: LauncherIdentityProps,
	model: LauncherIdentityModel,
	message: LauncherIdentityMessage,
	events: LauncherIdentityEvents,
}).make({
	init: () => ({ editing: null }),
	update: {
		ClickedEditTitle: ($) => $.evolve({ editing: 'title' }),
		ClickedEditSlug: ($) => $.evolve({ editing: 'slug' }),
		UpdatedTitleInput: ($, { value }) => $.emit(LauncherIdentityEvents.UpdatedTitle({ value })),
		UpdatedSlugInput: ($, { value }) => $.emit(LauncherIdentityEvents.UpdatedSlug({ value })),
		BlurredTitleInput: ($) =>
			$.evolve({ editing: (current) => (current === 'title' ? null : current) }).emit(
				LauncherIdentityEvents.BlurredTitle(),
			),
		BlurredSlugInput: ($) =>
			$.evolve({ editing: (current) => (current === 'slug' ? null : current) }).emit(
				LauncherIdentityEvents.BlurredSlug(),
			),
	},
	view: (h, model) => {
		const { title, slug, generating } = h.props
		const disabled = h.props.disabled ?? false
		const { editing } = model

		if (!title.trim() && !slug.trim() && editing === null) {
			// A view draws one node: this one takes no space, as React's null did.
			if (!generating) {
				return h.div.class('hidden')
			}
			return h.section
				.attr('aria-label', 'Task identity')
				.class('flex min-h-6 w-full items-center px-0.5')
				.children(GeneratingIdentitySpinner(h))
		}

		return h.section
			.attr('aria-label', 'Task identity')
			.class('flex min-h-6 w-full min-w-0 flex-wrap items-center gap-3 px-0.5 text-sm')
			.children(
				editing === 'title'
					? IdentityInput(h, { value: title, placeholder: 'Task title' })
							.attr('aria-label', 'Task title')
							.disabled(disabled)
							.onMount(EditIdentityField())
							.on('input', ({ value }) => LauncherIdentityMessage.UpdatedTitleInput({ value }))
							.on('blur', LauncherIdentityMessage.BlurredTitleInput())
					: h.button
							.key('title')
							.attr('type', 'button')
							.class(
								'min-w-0 cursor-pointer truncate text-left transition-colors hover:text-[var(--terminal-accent)]',
							)
							.attr('title', 'Edit title')
							.disabled(disabled)
							.on('click', LauncherIdentityMessage.ClickedEditTitle())
							.children(title.trim() || 'Add title'),
				editing === 'slug'
					? IdentityInput(h, { class: 'text-muted-foreground', value: slug, placeholder: 'task-slug' })
							.attr('aria-label', 'Task slug')
							.disabled(disabled)
							.attr('spellcheck', 'false')
							.onMount(EditIdentityField())
							.on('input', ({ value }) => LauncherIdentityMessage.UpdatedSlugInput({ value }))
							.on('blur', LauncherIdentityMessage.BlurredSlugInput())
					: h.span
							.key('slug')
							.class('flex min-w-0 items-center gap-1')
							.children(
								h.button
									.attr('type', 'button')
									.class(
										cn(
											'min-w-0 cursor-pointer truncate text-left text-muted-foreground transition-colors hover:text-[var(--terminal-accent)]',
											!slug.trim() && 'italic',
										),
									)
									.attr('title', 'Edit slug')
									.disabled(disabled)
									.on('click', LauncherIdentityMessage.ClickedEditSlug())
									.children(slug.trim() || 'Add slug'),
								Tooltip(h, {
									props: {},
									view: (tooltip) =>
										TooltipTrigger(
											tooltip,
											Button(h, {
												variant: 'ghost',
												size: 'icon',
												class: 'h-6 w-6 shrink-0',
												type: 'button',
											})
												.attr('aria-label', 'Edit task slug')
												.disabled(disabled)
												.on('click', LauncherIdentityMessage.ClickedEditSlug()),
										).children(
											Icon(h, 'Pencil', Pencil, {
												class: 'h-3.5 w-3.5 text-accent transition-colors hover:text-accent/80',
											}),
											TooltipContent(h, tooltip, { children: ['Edit slug'] }),
										),
								}),
							),
				generating ? GeneratingIdentitySpinner(h) : undefined,
			)
	},
})
