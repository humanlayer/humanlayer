import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandRoot,
} from '@humanlayer/ui/components/command.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema } from 'effect'
import { Check, ChevronsUpDown, EyeOff } from 'lucide'

export interface GitHubRepositoryOption {
	readonly connectionId: string
	readonly repositoryId: string
	readonly fullName: string
	readonly accountLogin: string
	readonly private: boolean
	readonly archived: boolean
}

const DEFAULT_LISTBOX_ID = 'github-repository-picker-listbox'
const DEFAULT_ARIA_LABEL = 'Select an installed repository'
const PLACEHOLDER = 'Select an installed repository'
// One group holds every repository: cmdk's group in the React picker had no heading.
const GROUP = 'repositories'

const GitHubRepositoryOptionSchema = Schema.Struct({
	connectionId: Schema.String,
	repositoryId: Schema.String,
	fullName: Schema.String,
	accountLogin: Schema.String,
	private: Schema.Boolean,
	archived: Schema.Boolean,
})

export const GitHubRepositoryPickerProps = Schema.Struct({
	repositories: Schema.Array(GitHubRepositoryOptionSchema),
	selectedRepositoryId: Schema.NullOr(Schema.String),
})

export const GitHubRepositoryPickerEvents = UiSchema.TaggedEnum({
	Selected: { repository: GitHubRepositoryOptionSchema },
})

const GitHubRepositoryPickerMessage = UiSchema.TaggedEnum({
	ChangedOpenPopover: { open: Schema.Boolean },
	UpdatedSearch: { search: Schema.String },
	PickedCommandItem: { value: Schema.String },
})

const valueOf = (repository: GitHubRepositoryOption) => `${repository.connectionId}:${repository.repositoryId}`

// The React picker kept `open` in its own state, closed the popover when a repository was picked, and lost the
// search (cmdk's) whenever the popover content unmounted. The owner holds `open` and the search, and clears the
// search on every open and close, as the unmounted content did. It cannot re-key the command: it wraps the whole view.
const GitHubRepositoryPickerOwner = Html.component({
	name: 'GitHubRepositoryPickerOwner',
	props: GitHubRepositoryPickerProps,
	model: Schema.Struct({ open: Schema.Boolean, search: Schema.String, triggerId: Schema.String }),
	message: GitHubRepositoryPickerMessage,
	events: GitHubRepositoryPickerEvents,
}).make({
	// The kit places the popup against a trigger by id: without an explicit one it can land at the top-left corner.
	init: () => ({ open: false, search: '', triggerId: `github-repository-picker-${crypto.randomUUID()}` }),
	update: {
		ChangedOpenPopover: ($, { open }) => $.evolve({ open, search: '' }),
		UpdatedSearch: ($, { search }) => $.evolve({ search }),
		PickedCommandItem: ($, { value }) => {
			const repository = $.props.repositories.find((candidate) => valueOf(candidate) === value)
			if (repository === undefined) {
				return $.model
			}
			return $.evolve({ open: false, search: '' }).emit(GitHubRepositoryPickerEvents.Selected({ repository }))
		},
	},
	parts: (p, model) =>
		p.child(Popover, {
			props: { open: model.open, align: 'start', sideOffset: 4, triggerId: model.triggerId },
			onEmit: { ChangedOpen: ({ open }) => GitHubRepositoryPickerMessage.ChangedOpenPopover({ open }) },
			parts: (popover) =>
				p.child(Command, {
					props: {
						items: p.props.repositories.map((repository) => ({
							value: valueOf(repository),
							keywords: [repository.fullName, repository.accountLogin],
							disabled: repository.archived,
							group: GROUP,
						})),
						search: model.search,
					},
					onEmit: {
						Typed: ({ search }) => GitHubRepositoryPickerMessage.UpdatedSearch({ search }),
						Picked: ({ value }) => GitHubRepositoryPickerMessage.PickedCommandItem({ value }),
						Highlighted: () => undefined,
					},
					parts: (command) => ({ popover, command, triggerId: model.triggerId }),
				}),
		}),
})

// `GitHubRepositoryPicker(h, { parent: h.div.class('...'), repositories, selectedRepositoryId, onSelect: (repository) => Msg })`.
// The popup is a top-layer popover drawn before its trigger inside the trigger's parent, so the caller passes that
// parent (the React trigger sat directly in the caller's element); the parent's own children come before the popup.
// `listboxId` is the trigger's aria-controls; it lands on the command's root, since the kit owns the ids of the list and the popup.
export const GitHubRepositoryPicker = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly parent: Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>
		// Attributes of the parent element (a Radix wrapper's `role`, `aria-label`), which a bare `h.div` cannot carry.
		readonly parentAttrs?: Readonly<Record<string, string>> | undefined
		readonly repositories: ReadonlyArray<GitHubRepositoryOption>
		readonly selectedRepositoryId: string | null
		readonly onSelect: (repository: GitHubRepositoryOption) => Msg | undefined
		readonly disabled?: boolean | undefined
		readonly ariaLabel?: string | undefined
		readonly listboxId?: string | undefined
	},
) => {
	const { repositories, selectedRepositoryId } = input
	const listboxId = input.listboxId ?? DEFAULT_LISTBOX_ID
	const selectedRepository = repositories.find((repository) => repository.repositoryId === selectedRepositoryId)

	return GitHubRepositoryPickerOwner(h, {
		key: input.key,
		props: { repositories, selectedRepositoryId },
		onEmit: { Selected: ({ repository }) => input.onSelect(repository) },
		view: ({ popover, command, triggerId }) =>
			input.parent.attrs(input.parentAttrs ?? {}).children(
				PopoverContent(h, popover, {
					class: 'w-auto min-w-[var(--anchor-width)] max-w-[var(--available-width)] p-0 md:min-w-[32rem]',
					children: [
						CommandRoot(h, command)
							.attr('id', listboxId)
							.children(
								CommandInput(h, command, { placeholder: 'Search installed repositories...' }),
								CommandList(h, command, {
									children: [
										CommandEmpty(h, command, {
											children: [
												repositories.length === 0
													? 'No repositories available'
													: 'No installed repositories match',
											],
										}),
										command.shown.length === 0
											? undefined
											: CommandGroup(h, {
													group: GROUP,
													children: command.shown.map((item) => {
														const repository = repositories.find(
															(candidate) => valueOf(candidate) === item.value,
														)
														if (repository === undefined) {
															return undefined
														}
														const isSelected =
															repository.repositoryId === selectedRepositoryId
														return CommandItem(h, command, {
															value: item.value,
															disabled: repository.archived,
															class: 'group gap-2',
															children: [
																Icon(h, 'Check', Check, {
																	class: cn(
																		'size-4 shrink-0',
																		isSelected ? 'opacity-100' : 'opacity-0',
																	),
																}),
																h.span
																	.class(
																		'min-w-0 flex-1 truncate font-mono text-xs font-medium',
																	)
																	.children(repository.fullName),
																repository.archived &&
																	h.span
																		.class(
																			'shrink-0 text-xs text-muted-foreground group-data-[selected=true]:text-background',
																		)
																		.children('Archived'),
																repository.private &&
																	Icon(h, 'EyeOff', EyeOff, {
																		class: 'size-3.5 shrink-0 text-muted-foreground group-data-[selected=true]:text-background',
																	}).attrs({
																		'aria-label': 'Private repository',
																		'aria-hidden': undefined,
																	}),
															],
														})
													}),
												}),
									],
								}),
							),
					],
				}),
				PopoverTrigger(
					popover,
					Button(h, {
						type: 'button',
						variant: 'outline',
						class: cn(
							'group w-full justify-between font-normal normal-case tracking-normal',
							!selectedRepository && 'text-muted-foreground',
						),
					}).attrs({
						id: triggerId,
						role: 'combobox',
						'aria-label': input.ariaLabel ?? DEFAULT_ARIA_LABEL,
						'aria-expanded': String(popover.open),
						'aria-controls': listboxId,
					}),
					{ disabled: (input.disabled ?? false) || repositories.length === 0 },
				).children(
					h.span.class('flex min-w-0 items-center gap-2').children(
						h.span
							.class('truncate font-mono text-xs')
							.children(selectedRepository?.fullName ?? PLACEHOLDER),
						selectedRepository?.private === true &&
							Icon(h, 'EyeOff', EyeOff, { class: 'size-3.5 shrink-0 text-muted-foreground' }).attrs({
								'aria-label': 'Private repository',
								'aria-hidden': undefined,
							}),
					),
					Icon(h, 'ChevronsUpDown', ChevronsUpDown, { class: 'ml-2 size-4 shrink-0 text-muted-foreground' }),
				),
			),
	})
}
