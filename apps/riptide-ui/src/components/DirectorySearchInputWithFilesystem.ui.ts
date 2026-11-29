import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import {
	Command as CommandOwner,
	CommandEmpty,
	CommandGroup,
	CommandItem,
	CommandList,
	CommandRoot,
} from '@humanlayer/ui/components/command.ui'
import { holdFocusInInput } from '@humanlayer/ui/components/directory-search-input.ui'
import { FieldError } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Popover, PopoverAnchor, PopoverContent } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { type FuzzyMatch, fuzzySearch, highlightMatches } from '@humanlayer/ui/lib/fuzzy-search'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { Clock, Folder } from 'lucide'

import { validateDirectoryExists } from '@/integrations/desktop/filesystem'
import {
	applyBrowseExpansion,
	applyDirectoryRead,
	expandBrowsePath,
	readBrowseDirectories,
	startFilesystemBrowse,
} from '@/integrations/desktop/filesystem.ui'
import {
	type BrowseExpansion,
	type DirectoryRead,
	filesystemBrowserFields,
	initialFilesystemBrowser,
} from '@/integrations/tauri/filesystem.ui'

type FilesystemPreviewItem = { name: string; path: string; matches?: FuzzyMatch['matches'] }
type RecentPreviewItem = { path: string; matches?: FuzzyMatch['matches'] }

const RECENT_LIMIT = 10
const FILESYSTEM_LIMIT = 10
// How long the dropdown stays after the input loses focus, so a press on an item still lands.
const CLOSE_DELAY = '200 millis'
const AUTO_FOCUS_DELAY = '100 millis'
const RECENT_GROUP = 'recent'
const PATHS_GROUP = 'paths'

const DirectoryInput = Html.ref('DirectorySearchInputWithFilesystem.input', 'input')

const KeepFocusInInput = Mount.makeStream('KeepFocusInDirectoryInput', {}, (node: HTMLInputElement) =>
	holdFocusInInput(node),
)

const silent = () => Component.noop

const DirectorySearchInputWithFilesystemMessage = UiSchema.TaggedEnum({
	UpdatedInput: { value: Schema.String },
	FocusedInput: {},
	BlurredInput: {},
	PressedArrowDown: {},
	PressedArrowUp: {},
	PressedEnter: {},
	PressedEscape: {},
	PressedTab: {},
	PickedDirectory: { value: Schema.String },
	ChangedValueProp: { value: Schema.String },
	CompletedExpandBrowsePath: { expansion: opaque<BrowseExpansion>() },
	CompletedReadBrowseDirectories: { read: opaque<DirectoryRead>() },
	CompletedValidateDirectory: { path: Schema.String, message: Schema.NullOr(Schema.String) },
	CompletedWaitBeforeClose: {},
	CompletedWaitBeforeAutoFocus: {},
})
type Message = typeof DirectorySearchInputWithFilesystemMessage.Type

export const DirectorySearchInputWithFilesystemProps = Schema.Struct({
	id: Schema.optional(Schema.String),
	ariaLabel: Schema.optional(Schema.String),
	value: Schema.optional(Schema.String),
	placeholder: Schema.optional(Schema.String),
	recentDirectories: Schema.optional(Schema.Array(Schema.String)),
	class: Schema.optional(Schema.String),
	style: Schema.optional(opaque<Html.Style>()),
	disabled: Schema.optional(Schema.Boolean),
	autoFocus: Schema.optional(Schema.Boolean),
	// The React `onConfirm` being given: Enter then confirms the path and takes focus out of the input.
	canConfirm: Schema.optional(Schema.Boolean),
})
type Props = typeof DirectorySearchInputWithFilesystemProps.Type

export const DirectorySearchInputWithFilesystemEvents = UiSchema.TaggedEnum({
	// `onChange(value)`: what the user typed, or the directory they picked or completed.
	RequestedValue: { value: Schema.String },
	// `onConfirm(path)`: Enter with `canConfirm`.
	Confirmed: { path: Schema.String },
	// `onBlur(path)`: the input was left, or a directory was picked, and the path has been checked.
	Validated: { path: Schema.String },
})
type Events = typeof DirectorySearchInputWithFilesystemEvents.Type

const DirectorySearchInputWithFilesystemModel = Schema.Struct({
	...filesystemBrowserFields,
	dropdownOpen: Schema.Boolean,
	isFocused: Schema.Boolean,
	recentPreview: opaque<ReadonlyArray<RecentPreviewItem>>(),
	selectedIndex: Schema.Number,
	validationError: Schema.NullOr(Schema.Struct({ path: Schema.String, message: Schema.String })),
	// What the user typed, until the `value` prop catches up: a render before the parent answers would write the old value over the typed text.
	pending: Schema.NullOr(Schema.String),
})
type Model = typeof DirectorySearchInputWithFilesystemModel.Type

type DirectoryCommand = Command.Command<Message | Component.Noop, never>

interface Plan {
	model: Model
	readonly commands: DirectoryCommand[]
	readonly events: Events[]
}

const WaitBeforeClose = Command.make('app/directory-search-input/WaitBeforeClose', { mode: 'switch' }, () =>
	Effect.sleep(CLOSE_DELAY).pipe(Effect.as(DirectorySearchInputWithFilesystemMessage.CompletedWaitBeforeClose())),
)

const WaitBeforeAutoFocus = Command.make('app/directory-search-input/WaitBeforeAutoFocus', {}, () =>
	Effect.sleep(AUTO_FOCUS_DELAY).pipe(
		Effect.as(DirectorySearchInputWithFilesystemMessage.CompletedWaitBeforeAutoFocus()),
	),
)

const ExpandBrowsePath = Command.make(
	'app/directory-search-input/ExpandBrowsePath',
	{ args: { searchPath: Schema.String } },
	({ searchPath }) =>
		expandBrowsePath(searchPath).pipe(
			Effect.map((expansion) =>
				DirectorySearchInputWithFilesystemMessage.CompletedExpandBrowsePath({ expansion }),
			),
		),
)

const ReadBrowseDirectories = Command.make(
	'app/directory-search-input/ReadBrowseDirectories',
	{ args: { basePath: Schema.String } },
	({ basePath }) =>
		readBrowseDirectories(basePath).pipe(
			Effect.map((read) => DirectorySearchInputWithFilesystemMessage.CompletedReadBrowseDirectories({ read })),
		),
)

const ValidateDirectory = Command.make(
	'app/directory-search-input/ValidateDirectory',
	{ args: { path: Schema.String } },
	({ path }) =>
		Effect.tryPromise(() => validateDirectoryExists(path)).pipe(
			Effect.match({
				onSuccess: (result) =>
					DirectorySearchInputWithFilesystemMessage.CompletedValidateDirectory({
						path,
						message: result.valid ? null : (result.error ?? 'Directory does not exist'),
					}),
				onFailure: () =>
					DirectorySearchInputWithFilesystemMessage.CompletedValidateDirectory({
						path,
						message: 'Directory does not exist',
					}),
			}),
		),
)

const recentItems = (recentDirectories: ReadonlyArray<string>): RecentPreviewItem[] =>
	recentDirectories.slice(0, RECENT_LIMIT).map((path) => ({ path }))

// Filter recent directories based on input.
const recentPreviewOf = (recentDirectories: ReadonlyArray<string>, search: string): RecentPreviewItem[] => {
	if (recentDirectories.length === 0) {
		return []
	}
	if (search === '') {
		return recentItems(recentDirectories)
	}
	return fuzzySearch(
		recentDirectories.map((path) => ({ path })),
		search,
		{ keys: ['path'], threshold: 0.3, includeMatches: true },
	).map((result) => ({ path: result.item.path, matches: result.matches }))
}

const filesystemPreviewOf = (model: Model, value: string): FilesystemPreviewItem[] => {
	if (!value || model.directories.length === 0) {
		return []
	}

	// Get the search term (text after last slash)
	const lastSlashIdx = value.lastIndexOf('/')
	const searchTerm = lastSlashIdx === -1 ? value : value.substring(lastSlashIdx + 1)

	if (searchTerm) {
		// Fuzzy search on directory names
		return fuzzySearch(
			model.directories.map((d) => ({ name: d.name, path: d.path })),
			searchTerm,
			{ keys: ['name'], threshold: 0.01, minMatchCharLength: 1, includeMatches: true },
		)
			.slice(0, FILESYSTEM_LIMIT)
			.map((result) => ({ name: result.item.name, path: result.item.path, matches: result.matches }))
	}

	// Show all directories when no search term (up to 10)
	return model.directories.slice(0, FILESYSTEM_LIMIT).map((d) => ({ name: d.name, path: d.path }))
}

const shownValueOf = (model: Model, props: Props): string => model.pending ?? props.value ?? ''

const newPlan = (model: Model): Plan => ({ model, commands: [], events: [] })

// `browse(path)` of the hook: its pieces drive the Model and the Commands.
const browse = (plan: Plan, path: string) => {
	const started = startFilesystemBrowse(plan.model)
	plan.model = { ...plan.model, ...started.model }
	if (started.expand) {
		plan.commands.push(ExpandBrowsePath.make({ searchPath: path }))
	}
}

const validateAndNotify = (plan: Plan, path: string) => {
	if (path.trim()) {
		plan.commands.push(ValidateDirectory.make({ path }))
		return
	}
	plan.model = { ...plan.model, validationError: null }
	plan.events.push(DirectorySearchInputWithFilesystemEvents.Validated({ path }))
}

const selectPath = (plan: Plan, path: string) => {
	plan.events.push(DirectorySearchInputWithFilesystemEvents.RequestedValue({ value: path }))
	browse(plan, path)
	plan.model = { ...plan.model, validationError: null, dropdownOpen: false, pending: path }
	plan.commands.push(HtmlCommand.focus(DirectoryInput, silent))
	validateAndNotify(plan, path)
}

const itemAt = (model: Model, props: Props, index: number) => {
	const fsIndex = index - model.recentPreview.length
	return index < model.recentPreview.length
		? model.recentPreview[index]
		: filesystemPreviewOf(model, shownValueOf(model, props))[fsIndex]
}

type Context = Component.Update<Model, Message, Events, Props>

const commit = ($: Context, plan: Plan) =>
	$.set(plan.model)
		.emit(...plan.events)
		.run(...plan.commands)

const DirectorySearchInputWithFilesystemDef = Html.component({
	name: 'DirectorySearchInputWithFilesystem',
	props: DirectorySearchInputWithFilesystemProps,
	model: DirectorySearchInputWithFilesystemModel,
	message: DirectorySearchInputWithFilesystemMessage,
	events: DirectorySearchInputWithFilesystemEvents,
})

const HighlightedInline = <Msg>(
	h: Html.H<Msg>,
	input: { readonly text: string; readonly matches?: FuzzyMatch['matches'] | undefined; readonly matchKey: string },
) => {
	const match = input.matches?.find((m) => m.key === input.matchKey)
	if (!match) {
		return input.text
	}
	return highlightMatches(input.text, match.indices).map((segment, i) =>
		h.span
			.key(String(i))
			.class(cn(segment.highlighted && 'bg-accent/40 font-medium'))
			.children(segment.text),
	)
}

const itemClass = (selected: boolean) =>
	cn(
		'cursor-pointer',
		selected && '!bg-accent/20',
		'data-[selected=true]:!bg-accent/20',
		'[&[data-selected=true]]:text-foreground',
	)

// A directory field with a dropdown of recent directories and of the directories of the typed path.
// Draw it as `DirectorySearchInputWithFilesystem(h, { props: { value, placeholder?, recentDirectories?, class?, style?, id?, ariaLabel?, disabled?, autoFocus?, canConfirm? }, onEmit: { RequestedValue, Confirmed, Validated } })`.
// `canConfirm` stands for the React `onConfirm` being given. The React `ref` (a parent focusing the input) has no counterpart.
export const DirectorySearchInputWithFilesystem = DirectorySearchInputWithFilesystemDef.make({
	init: ($) => {
		const model: Model = {
			...initialFilesystemBrowser(),
			dropdownOpen: false,
			isFocused: false,
			recentPreview: [],
			selectedIndex: 0,
			validationError: null,
			pending: null,
		}
		return $.props.autoFocus === true ? $.set(model).run(WaitBeforeAutoFocus.make({})) : model
	},
	update: {
		UpdatedInput: ($, { value }) => {
			const recentDirectories = $.props.recentDirectories ?? []
			const plan = newPlan({
				...$.model,
				dropdownOpen: value.length > 0 || recentDirectories.length > 0,
				recentPreview: recentPreviewOf(recentDirectories, value),
				selectedIndex: 0,
				validationError: null,
				pending: value,
			})
			plan.events.push(DirectorySearchInputWithFilesystemEvents.RequestedValue({ value }))
			if (value) {
				browse(plan, value)
			}
			return commit($, plan)
		},
		FocusedInput: ($) => $.evolve({ isFocused: true }),
		BlurredInput: ($) => {
			const plan = newPlan({ ...$.model, isFocused: false })
			plan.commands.push(WaitBeforeClose.make({}))
			validateAndNotify(plan, shownValueOf($.model, $.props))
			return commit($, plan)
		},
		CompletedWaitBeforeClose: ($) => $.evolve({ dropdownOpen: false }),
		CompletedWaitBeforeAutoFocus: ($) => $.run(HtmlCommand.focus(DirectoryInput, silent)),
		ChangedValueProp: ($, { value }) => ($.model.pending === value ? $.evolve({ pending: null }) : $.model),
		CompletedExpandBrowsePath: ($, { expansion }) => {
			const applied = applyBrowseExpansion($.model, expansion)
			const plan = newPlan({ ...$.model, ...applied.model })
			if (applied.read !== null) {
				plan.commands.push(ReadBrowseDirectories.make({ basePath: applied.read }))
			}
			return commit($, plan)
		},
		CompletedReadBrowseDirectories: ($, { read }) => $.set({ ...$.model, ...applyDirectoryRead($.model, read) }),
		CompletedValidateDirectory: ($, { path, message }) =>
			$.evolve({ validationError: message === null ? null : { path, message } }).emit(
				DirectorySearchInputWithFilesystemEvents.Validated({ path }),
			),
		PickedDirectory: ($, { value }) => {
			const recent = $.model.recentPreview.find((item) => item.path === value)
			const filesystem = filesystemPreviewOf($.model, shownValueOf($.model, $.props)).find(
				(item) => item.name === value,
			)
			const path = recent?.path ?? filesystem?.path
			if (path === undefined) {
				return $.model
			}
			const plan = newPlan($.model)
			selectPath(plan, path)
			return commit($, plan)
		},
		PressedArrowDown: ($) => {
			const value = shownValueOf($.model, $.props)
			const recentDirectories = $.props.recentDirectories ?? []
			const totalItems = $.model.recentPreview.length + filesystemPreviewOf($.model, value).length
			let model = $.model
			// Open dropdown on arrow down if not open
			if (!model.dropdownOpen && (recentDirectories.length > 0 || value)) {
				model = { ...model, dropdownOpen: true, recentPreview: recentItems(recentDirectories) }
			}
			if (totalItems > 0) {
				model = { ...model, selectedIndex: ($.model.selectedIndex + 1) % totalItems }
			}
			return model
		},
		PressedArrowUp: ($) => {
			const totalItems =
				$.model.recentPreview.length + filesystemPreviewOf($.model, shownValueOf($.model, $.props)).length
			return totalItems > 0
				? $.evolve({ selectedIndex: ($.model.selectedIndex - 1 + totalItems) % totalItems })
				: $.model
		},
		PressedEnter: ($) => {
			const value = shownValueOf($.model, $.props)
			const recentDirectories = $.props.recentDirectories ?? []
			const canConfirm = $.props.canConfirm === true
			const plan = newPlan($.model)
			if (!$.model.dropdownOpen && !canConfirm) {
				// Dropdown is closed - open it and populate recent directories
				plan.model = { ...plan.model, dropdownOpen: true, recentPreview: recentItems(recentDirectories) }
				return commit($, plan)
			}
			let confirmedPath = value
			if ($.model.dropdownOpen) {
				// Dropdown is open - select item if highlighted, otherwise accept typed value
				const totalItems = $.model.recentPreview.length + filesystemPreviewOf($.model, value).length
				if (totalItems > 0 && $.model.selectedIndex < totalItems) {
					const item = itemAt($.model, $.props, $.model.selectedIndex)
					if (item) {
						confirmedPath = item.path
						selectPath(plan, item.path)
					}
				}
				plan.model = { ...plan.model, dropdownOpen: false }
			}
			if (canConfirm) {
				plan.commands.push(HtmlCommand.blur(DirectoryInput, silent))
				plan.events.push(DirectorySearchInputWithFilesystemEvents.Confirmed({ path: confirmedPath }))
			}
			return commit($, plan)
		},
		PressedEscape: ($) => ($.model.dropdownOpen ? $.evolve({ dropdownOpen: false }) : $.model),
		PressedTab: ($) => {
			// Tab completion when dropdown is open
			if (!$.model.dropdownOpen) {
				return $.model
			}
			const filesystemPreview = filesystemPreviewOf($.model, shownValueOf($.model, $.props))
			if (filesystemPreview.length === 0) {
				// No filesystem suggestions - block Tab to prevent accidental navigation
				return $.model
			}
			// Get the highlighted filesystem item (accounting for recent items offset)
			let fsIndex = $.model.selectedIndex - $.model.recentPreview.length
			// If selection is in recent section or invalid, default to first filesystem item
			if (fsIndex < 0 || fsIndex >= filesystemPreview.length) {
				fsIndex = 0
			}
			const completionItem = filesystemPreview[fsIndex]
			if (!completionItem) {
				return $.model
			}
			const plan = newPlan({
				...$.model,
				pending: completionItem.path,
				// Reset selection to first item for the new results
				selectedIndex: $.model.recentPreview.length,
			})
			plan.events.push(DirectorySearchInputWithFilesystemEvents.RequestedValue({ value: completionItem.path }))
			browse(plan, completionItem.path)
			return commit($, plan)
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('value', [props.value ?? ''], ([value]) =>
			Stream.make(DirectorySearchInputWithFilesystemMessage.ChangedValueProp({ value })),
		),
	],
	view: (h, model) => {
		const {
			id,
			ariaLabel,
			placeholder = 'where are you writing code today?',
			class: className,
			style,
			disabled = false,
		} = h.props
		const value = shownValueOf(model, h.props)
		const filesystemPreview = filesystemPreviewOf(model, value)
		const recentPreview = model.recentPreview
		const hasResults = recentPreview.length > 0 || filesystemPreview.length > 0
		const validationMessage = model.validationError?.path === value ? model.validationError.message : null
		const anchorId = h.id('anchor')
		const recentCount = recentPreview.length
		const open = model.dropdownOpen && model.isFocused && hasResults

		const root = h.div.class('relative')

		return (style === undefined ? root : root.style(style)).children(
			Popover(h, {
				props: {
					open,
					modal: false,
					side: 'bottom',
					align: 'start',
					sideOffset: 4,
					avoidCollisions: false,
					initialFocus: false,
					anchor: anchorId,
				},
				onEmit: { ChangedOpen: () => undefined },
				view: (popover) =>
					h.div.class('contents').children(
						PopoverContent(h, popover, {
							class: 'w-[var(--anchor-width)] p-0',
							children: [
								CommandOwner(h, {
									props: {
										items: [
											...recentPreview.map((item) => ({ value: item.path, group: RECENT_GROUP })),
											...filesystemPreview.map((item) => ({
												value: item.name,
												group: PATHS_GROUP,
											})),
										],
									},
									onEmit: {
										Typed: () => undefined,
										Picked: ({ value: picked }) =>
											DirectorySearchInputWithFilesystemMessage.PickedDirectory({
												value: picked,
											}),
										Highlighted: () => undefined,
									},
									view: (command) =>
										// Keeps focus in the input when an item is pressed, as the content's `onMouseDown` preventDefault did.
										CommandRoot(h, command)
											.on('mousedown', () => undefined, { preventDefault: 'always' })
											.children(
												CommandList(h, command, {
													children: [
														hasResults
															? null
															: CommandEmpty(h, command, {
																	class: 'py-2 text-sm text-muted-foreground',
																	children: [
																		model.error || 'No matching directories',
																	],
																}),
														recentPreview.length === 0
															? null
															: CommandGroup(h, {
																	group: RECENT_GROUP,
																	heading: 'Recent Directories',
																	children: recentPreview.map((item, idx) =>
																		CommandItem(h, command, {
																			value: item.path,
																			class: itemClass(
																				model.selectedIndex === idx,
																			),
																			children: [
																				h.div
																					.class(
																						'flex items-center gap-2 w-full',
																					)
																					.children(
																						Icon(h, 'Clock', Clock, {
																							class: 'w-4 h-4 flex-shrink-0',
																						}),
																						h.span
																							.class(
																								'flex-1 truncate font-mono text-sm',
																							)
																							.children(
																								HighlightedInline(h, {
																									text: item.path,
																									matches:
																										item.matches,
																									matchKey: 'path',
																								}),
																							),
																					),
																			],
																		}).key(`recent-${item.path}`),
																	),
																}).key(RECENT_GROUP),
														filesystemPreview.length === 0
															? null
															: CommandGroup(h, {
																	group: PATHS_GROUP,
																	heading: 'Paths',
																	children: filesystemPreview.map((item, fsIdx) =>
																		CommandItem(h, command, {
																			value: item.name,
																			class: itemClass(
																				model.selectedIndex ===
																					recentCount + fsIdx,
																			),
																			children: [
																				h.div
																					.class(
																						'flex items-center gap-2 w-full',
																					)
																					.children(
																						Icon(h, 'Folder', Folder, {
																							class: 'w-4 h-4 flex-shrink-0',
																						}),
																						h.span
																							.class(
																								'flex-1 truncate font-mono text-sm',
																							)
																							.children(
																								HighlightedInline(h, {
																									text: item.name,
																									matches:
																										item.matches,
																									matchKey: 'name',
																								}),
																							),
																					),
																			],
																		}).key(`fs-${item.path}`),
																	),
																}).key(PATHS_GROUP),
													],
												}),
											),
								}),
							],
						}),
						// Keyed so that the popup appearing before it does not make the input a new element, which would drop its focus.
						PopoverAnchor(h.div, anchorId)
							.key('anchor')
							.children(
								Input(h, { class: cn('font-mono', className) })
									.ref(DirectoryInput)
									.onMount(KeepFocusInInput())
									.attr('id', id)
									.attr('aria-label', ariaLabel)
									.attr('aria-invalid', String(validationMessage !== null))
									.value(value)
									.attr('placeholder', placeholder)
									.disabled(disabled)
									.on('input', ({ value: typed }) =>
										DirectorySearchInputWithFilesystemMessage.UpdatedInput({ value: typed }),
									)
									.on('focus', DirectorySearchInputWithFilesystemMessage.FocusedInput())
									.on('blur', DirectorySearchInputWithFilesystemMessage.BlurredInput())
									.on(
										'keydown',
										({ key, ctrl, meta }) => {
											switch (key) {
												case 'ArrowDown':
													return DirectorySearchInputWithFilesystemMessage.PressedArrowDown()
												case 'ArrowUp':
													return DirectorySearchInputWithFilesystemMessage.PressedArrowUp()
												case 'Enter':
													return meta || ctrl
														? undefined
														: DirectorySearchInputWithFilesystemMessage.PressedEnter()
												case 'Escape':
													return model.dropdownOpen
														? DirectorySearchInputWithFilesystemMessage.PressedEscape()
														: undefined
												case 'Tab':
													return model.dropdownOpen
														? DirectorySearchInputWithFilesystemMessage.PressedTab()
														: undefined
												default:
													return undefined
											}
										},
										{ preventDefault: true },
									),
							),
						validationMessage === null
							? null
							: FieldError(h, { class: 'mt-1', children: [validationMessage] }),
					),
			}),
		)
	},
})
