import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { matchSlashCommands } from '@humanlayer/ui/lib/slash-command-match'
import { Effect, Schema, Stream } from 'effect'
import { File, FileText, Folder } from 'lucide'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import type { FileMatch } from '@/integrations/desktop/filesystem'
import type { SlashCommand } from '@/minimalist/lib/data'
import { artifactsOfTaskStream } from '@/minimalist/lib/data.ui'
import { insertMention, type Mention, mentionAt, mentionsOf } from '@/minimalist/lib/mentions'
import { debouncedMentionQueryStream, mentionFilesStream } from '@/minimalist/lib/mentions.ui'
import { getTextFromContent } from '@/utils/tiptap-content'

export type Suggestion = { kind: 'command'; command: SlashCommand } | { kind: 'mention'; mention: Mention }

const MentionScopeSchema = Schema.Struct({
	taskId: Schema.NullOr(Schema.String),
	hostId: Schema.NullOr(Schema.String),
	directory: Schema.NullOr(Schema.String),
})

// A key press, as far as the list and the composer care about it.
export const KeyPress = Schema.Struct({
	key: Schema.String,
	shift: Schema.Boolean,
	ctrl: Schema.Boolean,
	alt: Schema.Boolean,
	meta: Schema.Boolean,
	composing: Schema.Boolean,
})
export type KeyPress = typeof KeyPress.Type

export const SuggestionsProps = Schema.Struct({
	// The message text: `value` of the textarea.
	value: Schema.String,
	commands: opaque<SlashCommand[]>(),
	// `@` looks here: the task's documents, and the working directory when this machine runs the host.
	mentionScope: Schema.optional(MentionScopeSchema),
	// Keys the composer handles itself (send, stop). The list passes them on as `PressedKey` instead of swallowing them.
	takesKey: Schema.optional(opaque<(key: KeyPress) => boolean>()),
	// The caret offset of a field that is not a textarea (a rich-text editor reports its own): given, it replaces what
	// the textarea part reports, and the row the arrows are on starts over whenever `value` changes.
	caret: Schema.optional(Schema.NullOr(Schema.Number)),
})
export type SuggestionsProps = typeof SuggestionsProps.Type

export const SuggestionsEvents = UiSchema.TaggedEnum({
	// What the hook's `onChange` was: the message text a pick wants.
	RequestedChange: { value: Schema.String },
	// Where the caret goes once the new text is drawn (`selectRange`, or `setSelectionRange` on the textarea).
	RequestedSelection: { position: Schema.Number },
	// A key the list did not take, and `takesKey` did: the composer's own `onKeyDown`.
	PressedKey: KeyPress.fields,
})

const SuggestionsMessage = UiSchema.TaggedEnum({
	ChangedDebounced: { debounced: Schema.String },
	ChangedFiles: { files: opaque<readonly FileMatch[]>() },
	ChangedArtifacts: { artifacts: opaque<readonly TaskArtifact[]>() },
	MovedCaret: { caret: Schema.Number },
	PressedListKey: KeyPress.fields,
	PressedSuggestion: { index: Schema.Number },
	WaitedForFrame: { position: Schema.Number },
})

const WaitForFrame = Command.make(
	'app/minimalist/WaitForSuggestionFrame',
	{ args: { position: Schema.Number } },
	({ position }) =>
		Effect.callback<typeof SuggestionsMessage.Type>((resume) => {
			const frame = requestAnimationFrame(() =>
				resume(Effect.succeed(SuggestionsMessage.WaitedForFrame({ position }))),
			)
			return Effect.sync(() => cancelAnimationFrame(frame))
		}),
)

type ModelOf = {
	readonly active: number
	readonly caret: number | null
	readonly seenValue: string
	readonly dismissedAt: number | null
	readonly files: readonly FileMatch[]
	readonly artifacts: readonly TaskArtifact[]
}

// Slash commands while the message is a lone `/word`, otherwise `@` mentions at the caret.
const derive = (props: SuggestionsProps, model: ModelOf) => {
	const slashQuery = /^\/(\S*)$/.exec(props.value)?.[1]?.toLowerCase()
	const commandMatches =
		slashQuery === undefined ? [] : matchSlashCommands(props.commands, slashQuery, { atStartOfMessage: true })
	const caret = props.caret === undefined ? model.caret : props.caret
	const typed =
		props.mentionScope && commandMatches.length === 0 && caret !== null ? mentionAt(props.value, caret) : null
	const mention = typed && typed.start !== model.dismissedAt ? typed : null
	const mentions = mention ? mentionsOf(mention.query, model.artifacts, model.files) : []
	const items: Suggestion[] =
		commandMatches.length > 0
			? commandMatches.map((command) => ({
					kind: 'command',
					// SAFETY: matchSlashCommands returns the commands it was given, which are this app's SlashCommand.
					command: command as SlashCommand,
				}))
			: mentions.map((option) => ({ kind: 'mention', mention: option }))
	// A field that reports no caret of its own (`props.caret` given) starts the list over when its text changes.
	const active = props.caret !== undefined && props.value !== model.seenValue ? 0 : model.active
	const selected = Math.min(active, Math.max(0, items.length - 1))
	return { items, selected, mention, label: commandMatches.length > 0 ? 'Commands' : 'Mentions' }
}

type Derived = ReturnType<typeof derive>

// Whether the list takes this key: arrows move, Tab or Enter picks, Esc hides mentions until the next `@`.
export const suggestionListTakesKey = (list: { count: number; mention: boolean }, press: KeyPress): boolean => {
	if (list.count === 0 || press.composing) {
		return false
	}
	if (press.key === 'ArrowDown' || press.key === 'ArrowUp') {
		return true
	}
	if (press.key === 'Tab' || (press.key === 'Enter' && !press.shift)) {
		return true
	}
	return press.key === 'Escape' && list.mention
}

const listTakes = (derived: Derived, press: KeyPress): boolean =>
	suggestionListTakesKey({ count: derived.items.length, mention: derived.mention !== null }, press)

// What choosing a row does to the text: the new text, and for a mention where the caret goes. Null text: a row with
// nothing to insert (a mention that is no longer being typed).
type PickPlan = { readonly value: string | null; readonly caret: number | null }

const pickPlan = (props: SuggestionsProps, derived: Derived, item: Suggestion): PickPlan => {
	if (item.kind === 'command') {
		const id = item.command.insertText ?? item.command.name
		// Plain drafts carry the same skill instruction as a selected mention in the standard editor.
		const text = getTextFromContent({ type: 'mention', attrs: { id, label: item.command.name } })
		return { value: text === id ? `${text} ` : text, caret: null }
	}
	if (!derived.mention) {
		return { value: null, caret: null }
	}
	const next = insertMention(props.value, derived.mention, item.mention.insert)
	return { value: next.value, caret: next.caret }
}

const optionId = (listId: string, index: number) => `${listId}-${index}`

// The row the arrows are on stays in view.
const ScrollSelected = Mount.makeStream(
	'ScrollSuggestion',
	{ args: { selected: Schema.Number, count: Schema.Number } },
	(node: HTMLElement, args, changes) =>
		Stream.callback<Component.Noop>(
			Effect.fnUntraced(function* () {
				const scroll = (selected: number) => node.children[selected]?.scrollIntoView({ block: 'nearest' })
				scroll(args.selected)
				yield* Stream.runForEach(changes, (next) => Effect.sync(() => scroll(next.selected))).pipe(
					Effect.forkScoped,
				)
			}),
		),
)

/**
 * The list above the composer, as a headless owner (the port of `useSuggestions`). It reads the message text and the
 * commands as props and asks for what it wants changed through events:
 *   Suggestions(h, {
 *     props: { value, commands, mentionScope?, takesKey? },
 *     onEmit: { RequestedChange: ({ value }) => ..., RequestedSelection: ({ position }) => ..., PressedKey: (press) => ... },
 *     view: (suggestions) => composer.children(SuggestionList(h, suggestions), suggestions.textarea(h.textarea).value(...)...),
 *   })
 * The textarea takes `suggestions.textarea(h.textarea)` for the aria attributes, the caret (`selectionchange`) and the
 * keys the list takes. The consumer handles the other keys itself, or lists them in `takesKey` to hear them as `PressedKey`
 * (the list lets go of the key's default, as the composer's own handler did). A picked mention asks for the caret with
 * `RequestedSelection`, one frame after the new text.
 */
export const Suggestions = Html.component({
	name: 'MinimalistSuggestions',
	props: SuggestionsProps,
	model: Schema.Struct({
		active: Schema.Number,
		caret: Schema.NullOr(Schema.Number),
		dismissedAt: Schema.NullOr(Schema.Number),
		// The message text the last caret report saw: a caret report with another text follows typing, which starts the list over.
		seenValue: Schema.String,
		debounced: Schema.String,
		files: opaque<readonly FileMatch[]>(),
		artifacts: opaque<readonly TaskArtifact[]>(),
	}),
	message: SuggestionsMessage,
	events: SuggestionsEvents,
	restore: false,
}).make({
	init: ({ props }) => ({
		active: 0,
		caret: null,
		dismissedAt: null,
		seenValue: props.value,
		debounced: '',
		files: [],
		artifacts: [],
	}),
	update: ($, message) => {
		const pick = (index: number) => {
			const derived = derive($.props, $.model)
			const item = derived.items[index]
			if (!item) {
				return $.model
			}
			const { value, caret } = pickPlan($.props, derived, item)
			if (value === null) {
				return $.evolve({ active: 0 })
			}
			if (caret === null) {
				return $.evolve({ active: 0 }).emit(SuggestionsEvents.RequestedChange({ value }))
			}
			return $.evolve({ active: 0, caret, seenValue: value })
				.emit(SuggestionsEvents.RequestedChange({ value }))
				.run(WaitForFrame.make({ position: caret }))
		}
		return SuggestionsMessage.match(message, {
			ChangedDebounced: ({ debounced }) => $.evolve({ debounced }),
			ChangedFiles: ({ files }) => $.evolve({ files }),
			ChangedArtifacts: ({ artifacts }) => $.evolve({ artifacts }),
			MovedCaret: ({ caret }) =>
				$.evolve({
					caret,
					active: $.props.value === $.model.seenValue ? $.model.active : 0,
					seenValue: $.props.value,
				}),
			PressedListKey: (press) => {
				const derived = derive($.props, $.model)
				if (!listTakes(derived, press)) {
					return $.emit(SuggestionsEvents.PressedKey(press))
				}
				if (press.key === 'ArrowDown' || press.key === 'ArrowUp') {
					const step = press.key === 'ArrowDown' ? 1 : -1
					return $.evolve({
						active: (derived.selected + step + derived.items.length) % derived.items.length,
						seenValue: $.props.caret === undefined ? $.model.seenValue : $.props.value,
					})
				}
				if (press.key === 'Escape') {
					return $.evolve({ dismissedAt: derived.mention?.start ?? null })
				}
				return pick(derived.selected)
			},
			PressedSuggestion: ({ index }) => pick(index),
			WaitedForFrame: ({ position }) => $.emit(SuggestionsEvents.RequestedSelection({ position })),
		})
	},
	subscriptions: ({ props, model }) => {
		const query = derive(props, model).mention?.query ?? null
		const scope = props.mentionScope
		return [
			Subscription.make('mention-query', [query ?? ''], ([typed]) =>
				debouncedMentionQueryStream(typed).pipe(
					Stream.map((debounced) => SuggestionsMessage.ChangedDebounced({ debounced })),
				),
			),
			Subscription.make(
				'mention-files',
				[scope?.hostId ?? null, scope?.directory ?? null, model.debounced, query !== null],
				([hostId, directory, debounced, active]) =>
					mentionFilesStream(hostId, directory, debounced, active).pipe(
						Stream.map((files) => SuggestionsMessage.ChangedFiles({ files })),
					),
			),
			Subscription.make('mention-docs', [scope?.taskId ?? null], ([taskId]) =>
				artifactsOfTaskStream(taskId).pipe(
					Stream.map((artifacts) => SuggestionsMessage.ChangedArtifacts({ artifacts })),
				),
			),
		]
	},
	parts: (p, model) => {
		const derived = derive(p.props, model)
		const { items, selected, label } = derived
		const listId = p.id('list')
		const open = items.length > 0
		return {
			items,
			active: selected,
			label,
			// For the textarea: which list it drives and which row the arrows are on, for screen readers.
			textarea: p.part('textarea', (b) =>
				b
					.attrs({
						'aria-autocomplete': 'list',
						'aria-controls': open ? listId : undefined,
						'aria-activedescendant': open ? optionId(listId, selected) : undefined,
					})
					.on('selectionchange', ({ selectionStart }) =>
						selectionStart === null ? undefined : SuggestionsMessage.MovedCaret({ caret: selectionStart }),
					)
					.on(
						'keydown',
						({ key, shift, ctrl, alt, meta, composing }) => {
							const press = { key, shift, ctrl, alt, meta, composing }
							return listTakes(derived, press) || p.props.takesKey?.(press) === true
								? SuggestionsMessage.PressedListKey(press)
								: undefined
						},
						{ preventDefault: true },
					),
			),
			// For a field that is no textarea (give `props.caret`): the keys the list takes, heard on the element around it.
			field: p.part('div', (b) =>
				b.on(
					'keydown',
					({ key, shift, ctrl, alt, meta, composing }) => {
						const press = { key, shift, ctrl, alt, meta, composing }
						return listTakes(derived, press) || p.props.takesKey?.(press) === true
							? SuggestionsMessage.PressedListKey(press)
							: undefined
					},
					{ preventDefault: true },
				),
			),
			list: p.part('div', (b) =>
				b
					.attrs({ id: listId, role: 'listbox', 'aria-label': label })
					.onMount(ScrollSelected({ selected, count: items.length })),
			),
			option: p.part('button', (b, index: number) =>
				b
					.attrs({
						id: optionId(listId, index),
						role: 'option',
						'aria-selected': String(index === selected),
						'data-active': String(index === selected),
					})
					// Keep focus, and the caret, in the textarea.
					.on('mousedown', () => SuggestionsMessage.PressedSuggestion({ index }), { preventDefault: true }),
			),
		}
	},
})

export interface SuggestionsParts {
	readonly items: readonly Suggestion[]
	readonly active: number
	readonly label: string
	readonly textarea: View.Part<'textarea', []>
	readonly field: View.Part<'div', []>
	readonly list: View.Part<'div', []>
	readonly option: View.Part<'button', [index: number]>
}

const MENTION_ICONS = {
	doc: ['FileText', FileText],
	dir: ['Folder', Folder],
	file: ['File', File],
} as const

const CommandRow = <Msg>(h: Html.H<Msg>, command: SlashCommand) => [
	h.span.key('name').class('mono').children(command.name),
	h.span.key('description').class('d ell').children(command.description),
	h.span.key('spacer').class('sp'),
	command.kind === 'skill' ? h.span.key('badge').class('badge').children('Skill') : null,
]

const MentionRow = <Msg>(h: Html.H<Msg>, mention: Mention) => {
	const [name, node] = MENTION_ICONS[mention.kind]
	return [
		Icon(h, name, node, { class: 'i sm', strokeWidth: 1.6 }).key('icon'),
		h.span.key('label').class('ell').children(mention.label),
		h.span.key('detail').class('d ell').children(mention.detail),
	]
}

/** The rows above the composer, or nothing when there are none. Call it inside the `view` of `Suggestions`. */
export const SuggestionList = <Msg>(h: Html.H<Msg>, suggestions: SuggestionsParts) => {
	const { items } = suggestions
	if (items.length === 0) {
		return null
	}
	return suggestions
		.list(h.div)
		.class('slash-menu')
		.children(
			items.map((item, index) =>
				suggestions
					.option(h.button.key(item.kind === 'command' ? item.command.name : item.mention.key), index)
					.attr('type', 'button')
					.class('mi')
					.children(item.kind === 'command' ? CommandRow(h, item.command) : MentionRow(h, item.mention)),
			),
		)
}
