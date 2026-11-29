import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlCommand } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Command as CommandOwner,
	CommandGroup,
	CommandItem,
	CommandList,
	CommandRoot,
	CommandSeparator,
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
import { Check, ChevronsUpDown, Folder, FolderTree, Pencil } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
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
	type FilesystemBrowserModel,
	filesystemBrowserFields,
	initialFilesystemBrowser,
} from '@/integrations/tauri/filesystem.ui'
import type { WorkspaceLaunchChoice } from '@/lib/workspace-launch'

const DirectoryInput = Html.ref('WorkspaceDirectorySelector.input', 'input')

const silent = () => Component.noop

const HANDLED_KEYS = ['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab']

const WorkspaceChoice = Schema.Struct({
	// Directory to launch in.
	path: Schema.String,
	label: Schema.String,
	kind: Schema.Literals(['root', 'repo']),
	primary: Schema.Boolean,
	description: Schema.optional(Schema.String),
})

export const WorkspaceDirectorySelectorProps = Schema.Struct({
	// Current working-directory value; matched against choice paths for the checked state.
	value: Schema.optional(Schema.String),
	choices: Schema.Array(WorkspaceChoice),
	// Browse/validate the local filesystem while editing (Tauri + colocated host only).
	enableFilesystemBrowsing: Schema.optional(Schema.Boolean),
	placeholder: Schema.optional(Schema.String),
	class: Schema.optional(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
	// The selected path is the planned task worktree and does not exist on this host yet.
	pendingWorkspaceSetup: Schema.optional(Schema.Boolean),
})

export const WorkspaceDirectorySelectorEvents = UiSchema.TaggedEnum({
	// The React `onChange(path)`: typed text, or a picked location.
	RequestedPath: { path: Schema.String },
	// The React `onBlur(path)`: the committed path, after the validation ran.
	CommittedPath: { path: Schema.String },
})

const SelectorMessage = UiSchema.TaggedEnum({
	ClickedDirectoryButton: {},
	UpdatedDirectoryInput: { value: Schema.String },
	PressedDirectoryInputKey: { key: Schema.String },
	BlurredDirectoryInput: {},
	PressedEscape: {},
	MovedPointerOverItem: { value: Schema.String },
	PickedItem: { value: Schema.String },
	CompletedValidatePath: { path: Schema.String, error: Schema.NullOr(Schema.String) },
	CompletedExpandBrowsePath: { expansion: opaque<BrowseExpansion>() },
	CompletedReadBrowseDirectories: { read: opaque<DirectoryRead>() },
})
type SelectorMessage = typeof SelectorMessage.Type

const SelectorModel = Schema.Struct({
	editing: Schema.Boolean,
	searchText: Schema.String,
	edited: Schema.Boolean,
	cmdkValue: Schema.NullOr(Schema.String),
	validationError: Schema.NullOr(Schema.String),
	...filesystemBrowserFields,
})
type SelectorModel = typeof SelectorModel.Type
type SelectorProps = typeof WorkspaceDirectorySelectorProps.Type
type SelectorEvents = typeof WorkspaceDirectorySelectorEvents.Type
type SelectorUpdate = Component.Update<SelectorModel, SelectorMessage, SelectorEvents, SelectorProps>

const ValidatePath = Command.make(
	'app/workspace-directory-selector/ValidatePath',
	{ args: { path: Schema.String } },
	({ path }) =>
		Effect.promise(() => validateDirectoryExists(path)).pipe(
			Effect.map((result) =>
				SelectorMessage.CompletedValidatePath({
					path,
					error: result.valid ? null : (result.error ?? 'Directory does not exist'),
				}),
			),
		),
)

const ExpandBrowsePath = Command.make(
	'app/workspace-directory-selector/ExpandBrowsePath',
	{ args: { searchPath: Schema.String } },
	({ searchPath }) =>
		expandBrowsePath(searchPath).pipe(
			Effect.map((expansion) => SelectorMessage.CompletedExpandBrowsePath({ expansion })),
		),
)

const ReadBrowseDirectories = Command.make(
	'app/workspace-directory-selector/ReadBrowseDirectories',
	{ args: { basePath: Schema.String } },
	({ basePath }) =>
		readBrowseDirectories(basePath).pipe(
			Effect.map((read) => SelectorMessage.CompletedReadBrowseDirectories({ read })),
		),
)

// The input appears when editing starts and takes focus then (the React ref callback); the popup's focus hand-off is held off it.
const FocusEditorInput = Mount.makeStream('FocusEditorInput', {}, (node: HTMLInputElement) =>
	holdFocusInInput(node, true),
)

const choiceTitle = (choice: WorkspaceLaunchChoice): string =>
	choice.description ? `${choice.path} — ${choice.description}` : choice.path

interface ItemBuilder<Self> {
	attrs(attributes: { readonly [name: string]: string | undefined }): Self
	on(event: 'pointermove', handler: SelectorMessage): Self
}

interface FilesystemPreviewItem {
	readonly name: string
	readonly path: string
	readonly matches?: FuzzyMatch['matches'] | undefined
}

// Everything the React component derived with `useMemo` from its props and state.
const deriveOf = (props: SelectorProps, model: SelectorModel) => {
	const { choices, value, enableFilesystemBrowsing = false } = props
	const { edited, searchText, directories, cmdkValue } = model
	const selectedChoice = choices.find((choice) => choice.path === value)
	const customChecked = !selectedChoice && Boolean(value)

	// While editing, narrow the workspace locations to ones matching the text so they remain reachable alongside the filesystem completions.
	const needle = searchText.trim().toLowerCase()
	const visibleChoices =
		!edited || !needle
			? choices
			: choices.filter(
					(choice) =>
						choice.label.toLowerCase().includes(needle) || choice.path.toLowerCase().includes(needle),
				)

	// Filesystem completions for the typed path: fuzzy-match the segment after the last slash against the browsed directory names.
	const filesystemPreview = ((): ReadonlyArray<FilesystemPreviewItem> => {
		if (!edited || !enableFilesystemBrowsing || !searchText || directories.length === 0) {
			return []
		}
		const lastSlashIdx = searchText.lastIndexOf('/')
		const searchTerm = lastSlashIdx === -1 ? searchText : searchText.substring(lastSlashIdx + 1)
		if (!searchTerm) {
			return directories.slice(0, 10).map((d) => ({ name: d.name, path: d.path }))
		}
		const searchResults = fuzzySearch(
			directories.map((d) => ({ name: d.name, path: d.path })),
			searchTerm,
			{ keys: ['name'], threshold: 0.01, minMatchCharLength: 1, includeMatches: true },
		)
		return searchResults.slice(0, 10).map((result) => ({
			name: result.item.name as string,
			path: result.item.path as string,
			matches: result.matches,
		}))
	})()

	// cmdk item values in rendered order: filesystem completions on top while typing, then workspace locations, then Custom.
	const orderedItemValues = [
		...filesystemPreview.map((item) => `fs:${item.path}`),
		...visibleChoices.map((choice) => `choice:${choice.path}`),
		'custom:',
	]
	const defaultCmdkValue = selectedChoice ? `choice:${selectedChoice.path}` : 'custom:'
	const fallbackCmdkValue = edited ? (orderedItemValues[0] ?? 'custom:') : defaultCmdkValue
	// The controlled cmdk selection: explicit hover/arrow value when set (and still rendered), else the derived default.
	const effectiveCmdkValue = cmdkValue && orderedItemValues.includes(cmdkValue) ? cmdkValue : fallbackCmdkValue
	const noResults = edited && visibleChoices.length === 0 && filesystemPreview.length === 0

	return {
		selectedChoice,
		customChecked,
		visibleChoices,
		filesystemPreview,
		orderedItemValues,
		effectiveCmdkValue,
		noResults,
	}
}

const browserOf = (model: SelectorModel): FilesystemBrowserModel => ({
	directories: model.directories,
	isLoading: model.isLoading,
	error: model.error,
	basePath: model.basePath,
	cache: model.cache,
})

const browserFieldsOf = (browser: FilesystemBrowserModel) => ({
	directories: browser.directories,
	isLoading: browser.isLoading,
	error: browser.error,
	basePath: browser.basePath,
})

// The React `commitAndClose`: close, then validate (when browsing the filesystem) and tell the parent the committed path.
const commitAndClose = ($: SelectorUpdate, path: string, requested = false) => {
	const requests = requested ? [WorkspaceDirectorySelectorEvents.RequestedPath({ path })] : []
	if (!$.model.editing) {
		return $.emit(...requests)
	}
	const validates = $.props.enableFilesystemBrowsing === true && path.trim() !== ''
	return validates
		? $.evolve({ editing: false })
				.emit(...requests)
				.run(ValidatePath.make({ path }))
		: $.evolve({ editing: false, validationError: null }).emit(
				...requests,
				WorkspaceDirectorySelectorEvents.CommittedPath({ path }),
			)
}

// Typing or completing a path: the new text, the parent told, and the browsed directories refreshed.
const editPath = (
	$: SelectorUpdate,
	fields: Pick<SelectorModel, 'searchText' | 'edited' | 'cmdkValue' | 'validationError'>,
	path: string,
	browses: boolean,
) => {
	const emitted = WorkspaceDirectorySelectorEvents.RequestedPath({ path })
	if (!browses) {
		return $.evolve(fields).emit(emitted)
	}
	const started = startFilesystemBrowse(browserOf($.model))
	const step = $.evolve({ ...fields, ...browserFieldsOf(started.model) }).emit(emitted)
	return started.expand ? step.run(ExpandBrowsePath.make({ searchPath: path })) : step
}

const selectChoice = ($: SelectorUpdate, choicePath: string) => commitAndClose($, choicePath, true)

// Completion fills the input and keeps editing for drilling into subdirectories.
const selectFilesystem = ($: SelectorUpdate, path: string) =>
	editPath(
		$,
		{ searchText: path, edited: $.model.edited, cmdkValue: null, validationError: $.model.validationError },
		path,
		$.props.enableFilesystemBrowsing === true,
	)

// Activate a dropdown row by its cmdk value (Enter key). Enter on a filesystem completion commits that path and closes; Custom accepts the typed path as-is.
const selectCmdkValue = ($: SelectorUpdate, itemValue: string) => {
	if (itemValue.startsWith('fs:')) {
		const completionPath = itemValue.slice('fs:'.length)
		return commitAndClose($, completionPath, true)
	}
	if (itemValue.startsWith('choice:')) {
		const choicePath = itemValue.slice('choice:'.length)
		if ($.props.choices.some((choice) => choice.path === choicePath)) {
			return selectChoice($, choicePath)
		}
	}
	return commitAndClose($, $.model.searchText)
}

// Custom keeps the editor open: focus returns to the input with the whole path selected.
const selectCustom = ($: SelectorUpdate) =>
	$.evolve({}).run(
		HtmlCommand.focus(DirectoryInput, silent),
		HtmlCommand.select(DirectoryInput, silent, { start: 0 }),
	)

// The working-directory selector for multi-repo workspace tasks. Closed, a combobox-style button showing the selected location or custom path; clicked, an input anchored to a dropdown of the workspace locations plus a "Custom" row.
// Draw it as `WorkspaceDirectorySelector(h, { props: { value?, choices, enableFilesystemBrowsing?, placeholder?, class?, disabled?, pendingWorkspaceSetup? }, onEmit: { RequestedPath: ({ path }) => msg, CommittedPath: ({ path }) => msg } })`.
// It declares the `sessions.draftLauncher.workspaceDirectorySelector` hotkey scope while editing (the React `HotkeyScopeBoundary`).
export const WorkspaceDirectorySelector = Html.component({
	name: 'WorkspaceDirectorySelector',
	props: WorkspaceDirectorySelectorProps,
	model: SelectorModel,
	message: SelectorMessage,
	events: WorkspaceDirectorySelectorEvents,
}).make({
	init: () => ({
		editing: false,
		searchText: '',
		edited: false,
		cmdkValue: null,
		validationError: null,
		...initialFilesystemBrowser(),
	}),
	update: {
		ClickedDirectoryButton: ($) =>
			$.evolve({ editing: true, searchText: $.props.value ?? '', edited: false, cmdkValue: null }),
		UpdatedDirectoryInput: ($, { value }) =>
			editPath(
				$,
				{ searchText: value, edited: true, cmdkValue: null, validationError: null },
				value,
				$.props.enableFilesystemBrowsing === true && value !== '',
			),
		BlurredDirectoryInput: ($) => commitAndClose($, $.model.searchText),
		PressedEscape: ($) => commitAndClose($, $.model.searchText),
		MovedPointerOverItem: ($, { value }) => $.evolve({ cmdkValue: value }),
		PressedDirectoryInputKey: ($, { key }) => {
			const derived = deriveOf($.props, $.model)
			if (key === 'ArrowDown' || key === 'ArrowUp') {
				const ordered = derived.orderedItemValues
				const delta = key === 'ArrowDown' ? 1 : -1
				const currentIndex = ordered.indexOf(derived.effectiveCmdkValue)
				const nextIndex = (currentIndex + delta + ordered.length) % ordered.length
				return $.evolve({ cmdkValue: ordered[nextIndex] ?? null })
			}
			if (key === 'Enter') {
				return selectCmdkValue($, derived.effectiveCmdkValue)
			}
			if (key === 'Escape') {
				return commitAndClose($, $.model.searchText)
			}
			// Tab-completes the highlighted (or first) filesystem suggestion.
			const firstCompletion = derived.filesystemPreview[0]
			if (key === 'Tab' && firstCompletion) {
				return selectFilesystem(
					$,
					derived.effectiveCmdkValue.startsWith('fs:')
						? derived.effectiveCmdkValue.slice('fs:'.length)
						: firstCompletion.path,
				)
			}
			return $.model
		},
		PickedItem: ($, { value }) => {
			if (value.startsWith('fs:')) {
				return selectFilesystem($, value.slice('fs:'.length))
			}
			if (value.startsWith('choice:')) {
				return selectChoice($, value.slice('choice:'.length))
			}
			return selectCustom($)
		},
		CompletedValidatePath: ($, { path, error }) =>
			$.evolve({ validationError: error }).emit(WorkspaceDirectorySelectorEvents.CommittedPath({ path })),
		CompletedExpandBrowsePath: ($, { expansion }) => {
			const applied = applyBrowseExpansion(browserOf($.model), expansion)
			const step = $.evolve(browserFieldsOf(applied.model))
			return applied.read === null ? step : step.run(ReadBrowseDirectories.make({ basePath: applied.read }))
		},
		CompletedReadBrowseDirectories: ($, { read }) =>
			$.evolve(browserFieldsOf(applyDirectoryRead(browserOf($.model), read))),
	},
	subscriptions: ({ model }) => [
		// <HotkeyScopeBoundary scope isActive={editing}>
		model.editing &&
			Subscription.make(
				'workspace-directory-selector-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.WORKSPACE_DIRECTORY_SELECTOR,
					rootScopeDisabled: false,
					componentName: 'WorkspaceDirectorySelector',
				}),
			),
		// Escape via the scoped hotkey too, in case focus has left the input; heard first and kept from the page-level Escape handler, as the input's own handler did.
		model.editing &&
			Subscription.make(
				'workspace-directory-selector-escape',
				hotkeyStream('Escape', {
					scopes: [HOTKEY_SCOPES.WORKSPACE_DIRECTORY_SELECTOR],
					enableOnFormTags: true,
					preventDefault: true,
					stopPropagation: true,
					eventListenerOptions: { capture: true },
				}).pipe(Stream.map(() => SelectorMessage.PressedEscape())),
			),
	],
	view: (h, model) => {
		const { value, placeholder = 'Select a directory to work in...', disabled = false } = h.props
		const pendingWorkspaceSetup = h.props.pendingWorkspaceSetup === true
		const listboxId = h.id('listbox')
		const anchorId = h.id('anchor')
		const derived = deriveOf(h.props, model)
		const { selectedChoice, filesystemPreview, visibleChoices, effectiveCmdkValue } = derived

		const highlightedText = (text: string, matches: FuzzyMatch['matches'] | undefined, matchKey: string) => {
			const match = matches?.find((m) => m.key === matchKey)
			if (!match) {
				return text
			}
			return highlightMatches(text, match.indices).map((segment, i) =>
				h.span
					.key(String(i))
					.class(cn(segment.highlighted && 'bg-accent/40 font-medium'))
					.children(segment.text),
			)
		}

		const kindIcon = (choice: { readonly kind: 'root' | 'repo' }, className: string) =>
			choice.kind === 'root'
				? Icon(h, 'FolderTree', FolderTree, { class: className })
				: Icon(h, 'Folder', Folder, { class: className })

		const buttonLabel = () => {
			if (selectedChoice) {
				return h.span
					.class('flex min-w-0 items-center gap-1.5 font-mono text-xs')
					.children(
						kindIcon(selectedChoice, 'h-3.5 w-3.5 shrink-0'),
						h.span.class('truncate').children(selectedChoice.label),
						selectedChoice.primary
							? h.span
									.class('shrink-0 text-muted-foreground group-hover:text-background')
									.children('· primary')
							: undefined,
						pendingWorkspaceSetup
							? h.span
									.class('shrink-0 text-warning group-hover:text-background')
									.children('· created after setup')
							: undefined,
					)
			}
			if (value) {
				return h.span
					.class('flex min-w-0 items-center gap-1.5 font-mono text-xs')
					.children(
						Icon(h, 'Pencil', Pencil, { class: 'h-3.5 w-3.5 shrink-0' }),
						h.span.class('truncate').children(value),
					)
			}
			return h.span.class('truncate').children(placeholder)
		}

		const buttonTitle = (): string | undefined => {
			if (pendingWorkspaceSetup) {
				return 'This task worktree will be created after you locate the repositories.'
			}
			if (selectedChoice) {
				return choiceTitle(selectedChoice)
			}
			return value || undefined
		}

		const directoryButton = () =>
			Button(h, {
				variant: 'outline',
				class: cn(
					'w-full justify-between font-normal normal-case tracking-normal group',
					!selectedChoice && !value && 'text-muted-foreground',
				),
			})
				.key('button')
				.attrs({
					role: 'combobox',
					'aria-expanded': 'false',
					'aria-controls': listboxId,
					title: buttonTitle(),
				})
				.disabled(disabled)
				.on('click', SelectorMessage.ClickedDirectoryButton())
				.children(
					buttonLabel(),
					Icon(h, 'ChevronsUpDown', ChevronsUpDown, {
						class: 'ml-2 h-4 w-4 shrink-0 stroke-accent group-hover:stroke-background',
					}),
				)

		const directoryInput = () =>
			Input(h, { class: 'font-mono' })
				.key('input')
				.ref(DirectoryInput)
				.onMount(FocusEditorInput())
				.attrs({
					role: 'combobox',
					'aria-expanded': 'true',
					'aria-controls': listboxId,
					'aria-invalid': String(Boolean(model.validationError)),
					spellcheck: 'false',
					placeholder: 'Enter a working directory...',
				})
				.value(model.searchText)
				.on('input', ({ value: typed }) => SelectorMessage.UpdatedDirectoryInput({ value: typed }))
				.on(
					'keydown',
					({ key }) =>
						HANDLED_KEYS.includes(key) ? SelectorMessage.PressedDirectoryInputKey({ key }) : undefined,
					{ preventDefault: true },
				)
				.on('blur', SelectorMessage.BlurredDirectoryInput())

		const items = [
			...filesystemPreview.map((item) => ({ value: `fs:${item.path}`, group: 'paths' })),
			...visibleChoices.map((choice) => ({ value: `choice:${choice.path}`, group: 'choices' })),
			{ value: 'custom:', group: 'custom' },
		]

		return Popover(h, {
			props: {
				open: model.editing,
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
				(h.props.class === undefined ? h.div : h.div.class(h.props.class)).children(
					PopoverContent(h, popover, {
						class: 'w-[var(--anchor-width)] p-0',
						children: [
							CommandOwner(h, {
								props: { items, shouldFilter: false },
								onEmit: {
									Typed: () => undefined,
									Picked: ({ value: picked }) => SelectorMessage.PickedItem({ value: picked }),
									Highlighted: () => undefined,
								},
								view: (command) => {
									const selectedOf = (itemValue: string) => String(effectiveCmdkValue === itemValue)
									// The cmdk selection is the owner's: the kit's own highlight is not used.
									const decorate = <B extends ItemBuilder<B>>(builder: B, itemValue: string): B =>
										builder
											.attrs({
												'aria-selected': selectedOf(itemValue),
												'data-selected': selectedOf(itemValue),
											})
											.on(
												'pointermove',
												SelectorMessage.MovedPointerOverItem({ value: itemValue }),
											)
									return CommandRoot(h, command).children(
										CommandList(h, command, {
											children: [
												filesystemPreview.length > 0
													? CommandGroup(h, {
															group: 'paths',
															heading: 'Paths',
															children: filesystemPreview.map((item) => {
																const itemValue = `fs:${item.path}`
																return decorate(
																	CommandItem(h, command, {
																		value: itemValue,
																		children: [
																			Icon(h, 'Folder', Folder, {
																				class: 'mr-2 h-4 w-4 shrink-0',
																			}),
																			h.span
																				.class('truncate font-mono text-xs')
																				.children(
																					highlightedText(
																						item.name,
																						item.matches,
																						'name',
																					),
																				),
																		],
																	}).attr('title', item.path),
																	itemValue,
																).key(itemValue)
															}),
														}).key('paths')
													: undefined,
												filesystemPreview.length > 0 && visibleChoices.length > 0
													? CommandSeparator(h, command)?.key('separator-paths')
													: undefined,
												visibleChoices.length > 0
													? CommandGroup(h, {
															group: 'choices',
															children: visibleChoices.map((choice) => {
																const itemValue = `choice:${choice.path}`
																return decorate(
																	CommandItem(h, command, {
																		value: itemValue,
																		class: 'group',
																		children: [
																			Icon(h, 'Check', Check, {
																				class: cn(
																					'mr-2 h-4 w-4',
																					value === choice.path
																						? 'opacity-100'
																						: 'opacity-0',
																				),
																			}),
																			kindIcon(
																				choice,
																				'mr-1.5 h-3.5 w-3.5 shrink-0',
																			),
																			h.span
																				.class('truncate font-mono text-xs')
																				.children(choice.label),
																			choice.primary
																				? h.span
																						.class(
																							'ml-1.5 shrink-0 text-xs text-muted-foreground group-data-[selected=true]:text-background',
																						)
																						.children('· primary')
																				: undefined,
																			choice.description
																				? h.span
																						.class(
																							'ml-auto max-w-[40%] truncate pl-2 text-xs text-muted-foreground',
																						)
																						.children(choice.description)
																				: undefined,
																		],
																	}).attr('title', choiceTitle(choice)),
																	itemValue,
																).key(itemValue)
															}),
														}).key('choices')
													: undefined,
												derived.noResults
													? h.div
															.key('no-results')
															.class('py-2 text-center text-sm text-muted-foreground')
															.children(model.error || 'No matching directories')
													: undefined,
												CommandSeparator(h, command)?.key('separator-custom'),
												CommandGroup(h, {
													group: 'custom',
													children: [
														decorate(
															CommandItem(h, command, {
																value: 'custom:',
																children: [
																	Icon(h, 'Check', Check, {
																		class: cn(
																			'mr-2 h-4 w-4',
																			derived.customChecked
																				? 'opacity-100'
																				: 'opacity-0',
																		),
																	}),
																	Icon(h, 'Pencil', Pencil, {
																		class: 'mr-1.5 h-3.5 w-3.5 shrink-0',
																	}),
																	h.span.class('text-xs').children('Custom'),
																	derived.customChecked && value
																		? h.span
																				.class(
																					'ml-auto max-w-[55%] truncate pl-2 font-mono text-xs text-muted-foreground',
																				)
																				.children(value)
																		: undefined,
																],
															}),
															'custom:',
														).key('custom:'),
													],
												}).key('custom'),
											],
										}).attr('id', listboxId),
									)
								},
							}),
						],
					})?.on('mousedown', () => undefined, { preventDefault: 'always' }),
					PopoverAnchor(h.div, anchorId)
						.key('anchor')
						.children(model.editing ? directoryInput() : directoryButton()),
					model.validationError
						? FieldError(h, { class: 'mt-1', children: [model.validationError] })
						: undefined,
				),
		})
	},
})
