import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { TITLE_GENERATION_DEBOUNCE_MS } from '@/hooks/useTitleAutoGenerate'
import { generateLauncherTaskSlug } from '@/lib/launcher-task-slug'
import { generateTaskSlug } from '@/lib/task-slug'
import type { LauncherV3FormValues, LauncherV3TicketAttachment } from '@/modules/launcher-v3/launcher-v3-form'
import { getTextFromContent } from '@/utils/tiptap-content'

import { LauncherIdentity } from './LauncherIdentity.ui'

/** Recognize generated initial values without drawing randomness during render. */
export function initialGeneratedSlug(title: string, slug: string): string | null {
	const suffix = slug.slice(-6)
	return /^[a-z0-9]{6}$/.test(suffix) && slug === generateLauncherTaskSlug(title, () => suffix) ? slug : null
}

// `useQuery` of the title generation: its options carry the text the answer is for.
const generatedTitleStream = (text: string, enabled: boolean) =>
	apiQueryStream(({ queryClient: api }) => {
		const baseOptions = api.ai.generateTitle.queryOptions({
			input: { text },
			context: { silent: true },
		})
		return {
			...baseOptions,
			enabled,
			queryFn: async (queryContext) => ({
				...(await baseOptions.queryFn(queryContext)),
				generatedForText: text,
			}),
		}
	})

type TitleQueryResult = Stream.Success<ReturnType<typeof generatedTitleStream>>

// The form's `title`, `slug`, `prompt` and `ticket` values come in as props, and a change goes out as an event.
export const LauncherIdentityWiredProps = Schema.Struct({
	title: Schema.String,
	slug: Schema.String,
	prompt: Schema.NullOr(opaque<NonNullable<LauncherV3FormValues['prompt']>>()),
	ticket: Schema.NullOr(opaque<LauncherV3TicketAttachment>()),
	disabled: Schema.optional(Schema.Boolean),
})

export const LauncherIdentityWiredModel = Schema.Struct({
	// `useDebounce(promptText, TITLE_GENERATION_DEBOUNCE_MS)`.
	debouncedPromptText: Schema.String,
	// The refs of the React component.
	lastGeneratedTitle: Schema.NullOr(Schema.String),
	lastGeneratedSlug: Schema.NullOr(Schema.String),
	lastGeneratedForText: Schema.NullOr(Schema.String),
	titleQuery: Schema.NullOr(opaque<TitleQueryResult>()),
})

export const LauncherIdentityWiredMessage = UiSchema.TaggedEnum({
	DebouncedPromptText: { text: Schema.String },
	ChangedTitleQuery: { result: opaque<TitleQueryResult>() },
	StartedIdentityApplication: { source: Schema.Literals(['title', 'ticket']) },
	UpdatedIdentityTitle: { value: Schema.String },
	BlurredIdentityTitle: {},
	UpdatedIdentitySlug: { value: Schema.String },
	BlurredIdentitySlug: {},
	SucceededGenerateTypedSlug: { slug: Schema.String },
	SucceededGenerateIdentitySlug: { title: Schema.String, slug: Schema.String },
})

export const LauncherIdentityWiredEvents = UiSchema.TaggedEnum({
	UpdatedTitle: { value: Schema.String },
	BlurredTitle: {},
	UpdatedSlug: { value: Schema.String },
	BlurredSlug: {},
	GeneratedIdentity: {},
})

type Props = typeof LauncherIdentityWiredProps.Type
type Model = typeof LauncherIdentityWiredModel.Type
type Message = typeof LauncherIdentityWiredMessage.Type
type Events = typeof LauncherIdentityWiredEvents.Type

// The slug has a random suffix, so it is made in a Command.
export const GenerateTypedSlug = Command.make(
	'app/launcherV3/GenerateTypedSlug',
	{ args: { title: Schema.String } },
	({ title }) =>
		Effect.sync(
			(): Message =>
				LauncherIdentityWiredMessage.SucceededGenerateTypedSlug({ slug: generateLauncherTaskSlug(title) }),
		),
)

export const GenerateIdentitySlug = Command.make(
	'app/launcherV3/GenerateIdentitySlug',
	{ args: { title: Schema.String, slugBase: Schema.String } },
	({ title, slugBase }) =>
		Effect.sync(
			(): Message =>
				LauncherIdentityWiredMessage.SucceededGenerateIdentitySlug({
					title,
					slug: generateLauncherTaskSlug(slugBase),
				}),
		),
)

const promptTextOf = (prompt: Props['prompt']): string => getTextFromContent(prompt).trim()

// A manual title wins and suppresses regeneration until the user clears it.
const titleFollowsGeneration = (props: Props, model: Model): boolean =>
	props.title.trim() === '' || props.title === model.lastGeneratedTitle

const slugFollowsTitle = (props: Props, model: Model): boolean =>
	props.slug.trim() === '' || props.slug === model.lastGeneratedSlug || props.slug === generateTaskSlug(props.title)

// Generation reacts to prompt edits, never to submit-driven disable toggles: once a response for the current text has
// arrived, only newer text (or a cleared title) fetches again. An attached ticket owns the identity.
const generationEnabledOf = (props: Props, model: Model): boolean =>
	props.disabled !== true &&
	!props.ticket &&
	model.debouncedPromptText.length > 0 &&
	titleFollowsGeneration(props, model) &&
	(model.debouncedPromptText !== model.lastGeneratedForText || props.title.trim() === '')

// The key of the generated title that is still for the current text: React mounted `ApplyTicketIdentity` under it.
const generatedTitleKeyOf = (model: Model): string | null => {
	const query = model.titleQuery
	return query?.data !== undefined && query.data.generatedForText === model.debouncedPromptText
		? String(query.dataUpdatedAt)
		: null
}

const ticketKeyOf = (props: Props): string | null =>
	props.ticket !== null && props.ticket.name.trim() !== ''
		? `${props.ticket.provider}:${props.ticket.ticketId}`
		: null

const generatedIdentityEvents = (title: string, slug: string | null, generatedSlug: string): ReadonlyArray<Events> => {
	const events: Array<Events> = [LauncherIdentityWiredEvents.UpdatedTitle({ value: title })]
	if (slug !== null) {
		events.push(LauncherIdentityWiredEvents.UpdatedSlug({ value: slug }))
	}
	if (generatedSlug.trim()) {
		events.push(LauncherIdentityWiredEvents.GeneratedIdentity())
	}
	return events
}

/**
 * `LauncherIdentityWired(h, { props: { title, slug, prompt, ticket, disabled? }, onEmit: { UpdatedTitle, BlurredTitle,
 * UpdatedSlug, BlurredSlug, GeneratedIdentity } })`: the identity line of the launcher. Generates a title and slug from
 * the prompt after it stops changing, or takes them from the attached ticket, unless the user wrote their own.
 */
export const LauncherIdentityWired = Html.component({
	name: 'LauncherIdentityWired',
	props: LauncherIdentityWiredProps,
	model: LauncherIdentityWiredModel,
	message: LauncherIdentityWiredMessage,
	events: LauncherIdentityWiredEvents,
}).make({
	init: ($) =>
		$.set({
			debouncedPromptText: promptTextOf($.props.prompt),
			lastGeneratedTitle: null,
			lastGeneratedSlug: initialGeneratedSlug($.props.title, $.props.slug),
			lastGeneratedForText: null,
			titleQuery: null,
		}),
	update: {
		DebouncedPromptText: ($, { text }) => $.evolve({ debouncedPromptText: text }),
		ChangedTitleQuery: ($, { result }) => $.evolve({ titleQuery: result }),
		StartedIdentityApplication: ($, { source }) => {
			const { props, model } = $
			const data = model.titleQuery?.data
			const candidate =
				source === 'title'
					? data === undefined
						? null
						: { generated: data.title, slugOverride: undefined, forText: data.generatedForText }
					: props.ticket === null
						? null
						: {
								generated: props.ticket.name.trim(),
								slugOverride: props.ticket.slug,
								forText: model.lastGeneratedForText,
							}
			if (candidate === null) {
				return model
			}
			const marked = $.evolve({ lastGeneratedForText: candidate.forText })
			const trimmed = candidate.generated.trim()
			if (!trimmed || !titleFollowsGeneration(props, model) || trimmed === props.title) {
				return marked
			}
			if (!slugFollowsTitle(props, model)) {
				return marked
					.evolve({ lastGeneratedTitle: trimmed })
					.emit(...generatedIdentityEvents(trimmed, null, props.slug))
			}
			return marked.run(
				GenerateIdentitySlug.make({ title: trimmed, slugBase: candidate.slugOverride?.trim() || trimmed }),
			)
		},
		UpdatedIdentityTitle: ($, { value }) => {
			const updated = $.emit(LauncherIdentityWiredEvents.UpdatedTitle({ value }))
			return slugFollowsTitle($.props, $.model) && value !== $.props.title
				? updated.run(GenerateTypedSlug.make({ title: value }))
				: updated
		},
		BlurredIdentityTitle: ($) => $.emit(LauncherIdentityWiredEvents.BlurredTitle()),
		UpdatedIdentitySlug: ($, { value }) => $.emit(LauncherIdentityWiredEvents.UpdatedSlug({ value })),
		BlurredIdentitySlug: ($) => $.emit(LauncherIdentityWiredEvents.BlurredSlug()),
		SucceededGenerateTypedSlug: ($, { slug }) =>
			$.evolve({ lastGeneratedSlug: slug }).emit(LauncherIdentityWiredEvents.UpdatedSlug({ value: slug })),
		SucceededGenerateIdentitySlug: ($, { title, slug }) =>
			$.evolve({ lastGeneratedTitle: title, lastGeneratedSlug: slug }).emit(
				...generatedIdentityEvents(title, slug, slug),
			),
	},
	subscriptions: ($) => {
		const generatedTitleKey = generatedTitleKeyOf($.model)
		const ticketKey = ticketKeyOf($.props)
		return [
			Subscription.make('debounced-prompt', [promptTextOf($.props.prompt)], ([text]) =>
				Stream.fromEffect(
					Effect.sleep(TITLE_GENERATION_DEBOUNCE_MS).pipe(
						Effect.as(LauncherIdentityWiredMessage.DebouncedPromptText({ text })),
					),
				),
			),
			Subscription.make(
				'generated-title',
				[$.model.debouncedPromptText, generationEnabledOf($.props, $.model)],
				([text, enabled]) =>
					generatedTitleStream(text, enabled).pipe(
						Stream.map((result) => LauncherIdentityWiredMessage.ChangedTitleQuery({ result })),
					),
			),
			generatedTitleKey !== null &&
				Subscription.make('apply-generated-title', [generatedTitleKey], () =>
					Stream.make(LauncherIdentityWiredMessage.StartedIdentityApplication({ source: 'title' })),
				),
			ticketKey !== null &&
				Subscription.make('apply-ticket-identity', [ticketKey], () =>
					Stream.make(LauncherIdentityWiredMessage.StartedIdentityApplication({ source: 'ticket' })),
				),
		]
	},
	view: (h, model) =>
		LauncherIdentity(h, {
			props: {
				title: h.props.title,
				slug: h.props.slug,
				generating: generationEnabledOf(h.props, model) && (model.titleQuery?.isFetching ?? false),
				disabled: h.props.disabled,
			},
			onEmit: {
				UpdatedTitle: ({ value }) => LauncherIdentityWiredMessage.UpdatedIdentityTitle({ value }),
				BlurredTitle: () => LauncherIdentityWiredMessage.BlurredIdentityTitle(),
				UpdatedSlug: ({ value }) => LauncherIdentityWiredMessage.UpdatedIdentitySlug({ value }),
				BlurredSlug: () => LauncherIdentityWiredMessage.BlurredIdentitySlug(),
			},
		}),
})
