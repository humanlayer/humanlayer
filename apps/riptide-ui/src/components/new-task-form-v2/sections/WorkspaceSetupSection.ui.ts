import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleRoot,
	CollapsibleTrigger,
} from '@humanlayer/ui/components/collapsible.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { RadioGroup, RadioGroupItem, RadioGroupRoot } from '@humanlayer/ui/components/radio-group.ui'
import { Tooltip, TooltipContent, TooltipDivTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { fuzzySearch } from '@humanlayer/ui/lib/fuzzy-search'
import { Data, Effect, Schema, Stream } from 'effect'
import { Bot, ChevronRight, ExternalLink, FileWarning, RefreshCw, Search, TriangleAlert } from 'lucide'
import type { UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useTaskSettingsStore } from '@/hooks/stores/taskSettingsStore'
import { effectiveHostStream } from '@/hooks/use-effective-host.ui'
import {
	invalidateWorkspaceConfig,
	LOADING_STATE,
	primaryLocalPathStream,
	type RepoSelection,
	repoSelectionOf,
	setAllReposSelected,
	setPrimaryLocalPath,
	storedRepoExclusionsStream,
	toggleRepo,
	workspaceConfigLoadStateStream,
} from '@/hooks/use-workspace-config-state.ui'
import { openWorkspaceConfigInEditor, writeWorkspaceConfig } from '@/integrations/desktop/workspace-config'
import { getWorkspaceNowExecutionMode } from '@/lib/new-task-form-helpers'
import type { RepoExclusions } from '@/lib/task-workspace-preferences'
import { isElectron, isTauri } from '@/lib/utils'
import {
	checkWorkspaceNowEligibility,
	DEFAULT_SINGLE_REPO_ENTRY,
	generateRepoConfigPreview,
	interpolateTemplate,
	repoBasename,
	WORKSPACE_CONFIG_DEFAULTS,
	type WorkspaceConfigLoadState,
} from '@/lib/workspace-config'
import type { EffectiveRepoEntry, EffectiveWorkspaceConfig } from '@/lib/workspace-config-schema'
import { applyPrimaryRepoSelection } from '@/lib/workspace-setup'

import type { Workflow, WorkspaceTiming } from './shared'
import { AxisSelector } from './shared.ui'

export function getWorkspaceTimingOptions(
	isRemoteHost: boolean,
	workflow: Workflow,
	workspaceNowExecutionMode: 'daemon' | 'form',
): {
	value: WorkspaceTiming
	label: string
	description?: string
	disabledReason?: string
}[] {
	return [
		{
			value: 'now',
			label: 'Now',
			description: 'Create worktree(s) before starting the task',
			disabledReason:
				isRemoteHost && workspaceNowExecutionMode === 'form'
					? 'Worktree setup on a remote host requires daemon-driven setup'
					: undefined,
		},
		{
			value: 'later',
			label: 'Later',
			description: 'Set up worktree(s) after planning (recommended for RPI)',
			disabledReason: workflow === 'oneshot' ? 'Oneshot has no deferred worktree step' : undefined,
		},
		{
			value: 'never',
			label: 'Never',
			description: 'Work in the base directory only, do not create worktree(s)',
		},
	]
}

export const PRIMARY_REPO_TOOLTIP =
	'Sessions launch in the primary repo by default. Claude settings and MCP configuration follow the launch repo; skills and instruction files load from every repo in the workspace.'

// The list caps at ~4-5 visible rows (max-h-96) and scrolls internally; the
// filter input only appears once there are enough repos to overflow that cap.
export const REPO_SEARCH_MIN_REPO_COUNT = 6

const WORKSPACE_CONFIG_FALLBACK_WARNING = 'Worktree configuration is required to use "Now".'

export function getWorkspaceConfigWarningMessage(
	workspaceNowIneligibleReason?: string,
	effectiveWorkspaceConfig?: EffectiveWorkspaceConfig | null,
	directory?: string,
): string {
	if (workspaceNowIneligibleReason) return workspaceNowIneligibleReason
	if (effectiveWorkspaceConfig?.isMissingConfig) {
		return `No workspace config found for this directory. Create .humanlayer/workspace.json in ${directory || 'your working directory'} to use "Now".`
	}
	if (effectiveWorkspaceConfig?.disabled) {
		return `Worktree setup is disabled in ${effectiveWorkspaceConfig.disabledSource}. Enable it to use "Now".`
	}
	return WORKSPACE_CONFIG_FALLBACK_WARNING
}

const WorkspaceTimingSchema = Schema.Literals(['now', 'later', 'never'])

type SettingsState = ReturnType<typeof useSettingsStore.getState>
type DefaultEditor = SettingsState['defaultEditor']

type RepoSelectionTarget = Parameters<typeof toggleRepo>[0]

// --- RepoSelectionList ---

const RepoSelectionListProps = Schema.Struct({
	repos: opaque<ReadonlyArray<EffectiveRepoEntry>>(),
	excludedLocalPaths: opaque<ReadonlySet<string>>(),
	selectedDirectory: Schema.String,
	/** The localPath of the repo shown as primary (per-task override or config-marked). null = none. */
	primaryLocalPath: Schema.NullOr(Schema.String),
})

const RepoSelectionListEvents = UiSchema.TaggedEnum({
	ToggledRepo: { localPath: Schema.String },
	SetAllSelected: { selected: Schema.Boolean },
	SelectedPrimary: { localPath: Schema.String },
})

const RepoSelectionListMessage = UiSchema.TaggedEnum({
	ToggledCollapsible: { open: Schema.Boolean },
	UpdatedSearchQuery: { value: Schema.String },
	ToggledRepoCheckbox: { localPath: Schema.String },
	ToggledAggregate: {},
	PickedPrimary: { value: Schema.String },
})

// The collapsible list of the repositories of a workspace config, with the primary-repo radio of each.
// Call: `RepoSelectionList(h, { props: { repos, excludedLocalPaths, selectedDirectory, primaryLocalPath }, onEmit })`.
const RepoSelectionList = Html.component({
	name: 'RepoSelectionList',
	props: RepoSelectionListProps,
	model: Schema.Struct({ searchQuery: Schema.String }),
	message: RepoSelectionListMessage,
	events: RepoSelectionListEvents,
}).make({
	init: () => ({ searchQuery: '' }),
	update: {
		// The query is cleared when the list closes.
		ToggledCollapsible: ($, { open }) => (open ? $.model : $.evolve({ searchQuery: '' })),
		UpdatedSearchQuery: ($, { value }) => $.evolve({ searchQuery: value }),
		ToggledRepoCheckbox: ($, { localPath }) => $.emit(RepoSelectionListEvents.ToggledRepo({ localPath })),
		ToggledAggregate: ($) => {
			const { repos, excludedLocalPaths } = $.props
			const selectedCount = repos.filter((repo) => !excludedLocalPaths.has(repo.localPath)).length
			const allSelected = selectedCount !== 0 && selectedCount === repos.length
			return $.emit(RepoSelectionListEvents.SetAllSelected({ selected: !allSelected }))
		},
		PickedPrimary: ($, { value }) => $.emit(RepoSelectionListEvents.SelectedPrimary({ localPath: value })),
	},
	view: (h, model) => {
		const { repos, excludedLocalPaths, selectedDirectory, primaryLocalPath } = h.props
		const selectedRepos = repos.filter((repo) => !excludedLocalPaths.has(repo.localPath))
		const selectedCount = selectedRepos.length
		const repoNames = selectedRepos.map((repo) => repoBasename(repo.localPath, selectedDirectory)).join(', ')
		// Single-repo workspaces are implicitly primary: no control to show
		const showPrimaryControl = repos.length > 1

		const trimmedQuery = model.searchQuery.trim()
		const showSearchInput = repos.length >= REPO_SEARCH_MIN_REPO_COUNT
		const filteredRepos: ReadonlyArray<EffectiveRepoEntry> = trimmedQuery
			? fuzzySearch([...repos], trimmedQuery, { keys: ['localPath', 'description'] }).map(
					// SAFETY: the matches are the entries of `repos`.
					(match) => match.item as EffectiveRepoEntry,
				)
			: repos

		// Compute aggregate checkbox state
		const aggregateState: 'none' | 'some' | 'all' =
			selectedCount === 0 ? 'none' : selectedCount === repos.length ? 'all' : 'some'
		const aggregateChecked = aggregateState === 'some' ? 'indeterminate' : aggregateState === 'all'

		return Collapsible(h, {
			props: { defaultOpen: false },
			onEmit: { Toggled: ({ open }) => RepoSelectionListMessage.ToggledCollapsible({ open }) },
			view: (collapsible) =>
				CollapsibleRoot(collapsible, h.div.class('rounded-md border bg-background/40')).children(
					CollapsibleTrigger(
						collapsible,
						h.button
							.attr('type', 'button')
							.class(
								'group flex w-full min-w-0 items-center justify-between gap-3 px-3 py-2 text-left text-xs font-medium hover:bg-muted/40',
							),
					).children(
						h.span
							.class('flex min-w-0 flex-1 items-baseline gap-2')
							.children(
								h.span.class('shrink-0').children('Repositories'),
								h.span
									.class('truncate font-mono font-normal text-muted-foreground')
									.children(repoNames),
							),
						h.span.class('flex shrink-0 items-center gap-2 text-muted-foreground').children(
							`${selectedCount} of ${repos.length} selected`,
							Icon(h, 'ChevronRight', ChevronRight, {
								class: 'size-3 transition-transform group-data-[state=open]:rotate-90',
							}),
						),
					),
					CollapsibleContent(collapsible, h.div)?.children(
						showSearchInput &&
							h.div.class('border-t px-3 py-2').children(
								h.div.class('relative').children(
									Icon(h, 'Search', Search, {
										class: 'pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground',
									}),
									Input(h, { class: 'h-7 pl-7 text-xs' })
										.value(model.searchQuery)
										.on('input', ({ value }) =>
											RepoSelectionListMessage.UpdatedSearchQuery({ value }),
										)
										.attr('placeholder', 'Filter by name or description')
										.attr('aria-label', 'Filter repositories'),
								),
							),
						RadioGroup(h, {
							props: {
								value: primaryLocalPath ?? '',
								items: showPrimaryControl
									? filteredRepos.map((repo) => ({
											value: repo.localPath,
											disabled: excludedLocalPaths.has(repo.localPath),
										}))
									: [],
							},
							onEmit: { Picked: ({ value }) => RepoSelectionListMessage.PickedPrimary({ value }) },
							view: (radioGroup) =>
								RadioGroupRoot(h, radioGroup, { class: 'block gap-0 border-t' }).children(
									// Aggregate checkbox row: acts on every repo, including ones hidden by the filter
									repos.length > 1 &&
										h.label
											.class(
												'flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/30 border-b',
											)
											.children(
												Checkbox(h, {
													key: 'aggregate',
													checked: aggregateChecked,
													onCheckedChange: () => RepoSelectionListMessage.ToggledAggregate(),
												}),
												h.span
													.class('text-xs font-medium text-muted-foreground')
													.children(aggregateState === 'all' ? 'Deselect all' : 'Select all'),
											),
									h.div.class('max-h-96 divide-y overflow-y-auto').children(
										filteredRepos.map((repo) => {
											const checked = !excludedLocalPaths.has(repo.localPath)
											const repoBaseName = repoBasename(repo.localPath, selectedDirectory)
											const primaryRadioId = `workspace-primary-${repo.localPath}`

											return h.div
												.key(repo.localPath)
												.class('flex items-start gap-3 p-3 hover:bg-muted/30')
												.children(
													h.label
														.class('flex min-w-0 flex-1 cursor-pointer items-start gap-3')
														.children(
															Checkbox(h, {
																key: `repo-${repo.localPath}`,
																checked,
																onCheckedChange: () =>
																	RepoSelectionListMessage.ToggledRepoCheckbox({
																		localPath: repo.localPath,
																	}),
																class: 'mt-0.5',
															}),
															h.div.class('min-w-0 flex-1 space-y-1.5').children(
																h.div
																	.class('flex flex-wrap items-center gap-2')
																	.children(
																		h.span
																			.class('font-mono text-xs text-foreground')
																			.children(repo.localPath),
																		repo.description &&
																			h.span
																				.class(
																					'truncate text-xs text-muted-foreground',
																				)
																				.children(repo.description),
																	),
																h.div
																	.class(
																		'grid gap-1 text-[11px] text-muted-foreground md:grid-cols-2',
																	)
																	.children(
																		h.div.class('min-w-0').children(
																			h.span
																				.class('uppercase tracking-wider')
																				.children('Worktree'),
																			' ',
																			h.span
																				.class('font-mono text-foreground')
																				.children(
																					interpolateTemplate(
																						'{{ REPOBASENAME }}',
																						{
																							REPOBASENAME: repoBaseName,
																						},
																					),
																				),
																		),
																		h.div
																			.class('min-w-0')
																			.children(
																				h.span
																					.class('uppercase tracking-wider')
																					.children('Source ref'),
																				' ',
																				h.span
																					.class('font-mono text-foreground')
																					.children(repo.sourceRef),
																			),
																		h.div
																			.class('min-w-0 md:col-span-2')
																			.children(
																				h.span
																					.class('uppercase tracking-wider')
																					.children('Setup command'),
																				' ',
																				h.span
																					.class('font-mono text-foreground')
																					.children(
																						repo.setupCommand || 'none',
																					),
																			),
																	),
															),
														),
													showPrimaryControl &&
														Tooltip(h, {
															key: `primary-tooltip-${repo.localPath}`,
															props: { side: 'left' },
															view: (tooltip) =>
																TooltipDivTrigger(
																	tooltip,
																	h.div.class(
																		'flex shrink-0 items-center gap-1.5 pt-0.5',
																	),
																).children(
																	RadioGroupItem(h, radioGroup, {
																		value: repo.localPath,
																		id: primaryRadioId,
																		class: 'size-3.5',
																	}),
																	h.label
																		.attr('for', primaryRadioId)
																		.class(
																			'cursor-pointer text-[11px] uppercase tracking-wider text-muted-foreground',
																		)
																		.children('Primary'),
																	TooltipContent(h, tooltip, {
																		class: 'max-w-64',
																		children: [PRIMARY_REPO_TOOLTIP],
																	}),
																),
														}),
												)
										}),
									),
									filteredRepos.length === 0 &&
										h.p
											.class('px-3 py-2.5 text-xs text-muted-foreground')
											.children(`No repositories match “${trimmedQuery}”`),
								),
						}),
					),
				),
		})
	},
})

// --- Section ---

export const WorkspaceSetupSectionProps = Schema.Struct({})

// The parent coordinates the agent configuration and the axis preferences (it knows the host and directory).
export const WorkspaceSetupSectionEvents = UiSchema.TaggedEnum({
	RequestedConfigureWorkspaceWithAgent: {},
	RequestedPersistAxisPreferences: { workspaceTiming: WorkspaceTimingSchema },
})

interface FormSnapshot {
	readonly workflow: Workflow | undefined
	readonly workspaceTiming: WorkspaceTiming | undefined
	readonly directory: string | undefined
	readonly slug: string | undefined
}

// `useWatch` on `workflow`, `workspaceTiming`, `directory` and `slug`. `null` while the store holds no form.
const readSnapshot = (form: UseFormReturn<NewTaskFormV2Input> | null): FormSnapshot | null =>
	form === null
		? null
		: {
				workflow: form.getValues('workflow'),
				workspaceTiming: form.getValues('workspaceTiming'),
				directory: form.getValues('directory'),
				slug: form.getValues('slug'),
			}

const sameSnapshot = (left: FormSnapshot | null, right: FormSnapshot | null) =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.workflow === right.workflow &&
		left.workspaceTiming === right.workspaceTiming &&
		left.directory === right.directory &&
		left.slug === right.slug)

// The form is set into the store on mount and cleared on unmount; its values are watched for as long as it is there.
const formStream = (form: UseFormReturn<NewTaskFormV2Input> | null): Stream.Stream<FormSnapshot | null> =>
	form === null
		? Stream.make(null)
		: storeStream({
				subscribe: (changed) => form.subscribe({ formState: { values: true }, callback: changed }),
				read: () => readSnapshot(form),
			}).pipe(Stream.changesWith(sameSnapshot))

const SectionModel = Schema.Struct({
	form: opaque<FormSnapshot | null>(),
	isSubmitting: Schema.Boolean,
	defaultEditor: opaque<DefaultEditor>(),
	daemonDrivenWorkspaceSetupEnabled: Schema.Boolean,
	hostId: Schema.String,
	isRemoteHost: Schema.Boolean,
	loadState: opaque<WorkspaceConfigLoadState>(),
	storedExclusions: opaque<RepoExclusions | undefined>(),
	primaryLocalPath: Schema.NullOr(Schema.String),
})
type Model = typeof SectionModel.Type

const SectionMessage = UiSchema.TaggedEnum({
	ChangedForm: { form: opaque<FormSnapshot | null>() },
	ChangedSubmitting: { isSubmitting: Schema.Boolean },
	ChangedDefaultEditor: { defaultEditor: opaque<DefaultEditor>() },
	ChangedDaemonDrivenWorkspaceSetup: { enabled: Schema.Boolean },
	ChangedHost: { hostId: Schema.String, isRemoteHost: Schema.Boolean },
	ChangedLoadState: { loadState: opaque<WorkspaceConfigLoadState>() },
	ChangedStoredExclusions: { storedExclusions: opaque<RepoExclusions | undefined>() },
	ChangedPrimaryLocalPath: { primaryLocalPath: Schema.NullOr(Schema.String) },
	PickedWorkspaceTiming: { value: WorkspaceTimingSchema },
	SucceededChangeWorkspaceTiming: { value: WorkspaceTimingSchema },
	ClickedConfigureWithAgent: {},
	ClickedOpenInEditor: {},
	ClickedRefresh: {},
	ClickedReset: {},
	ToggledRepo: { localPath: Schema.String },
	SetAllSelected: { selected: Schema.Boolean },
	SelectedPrimary: { localPath: Schema.String },
})

interface Derived {
	readonly isRemoteHost: boolean
	readonly workflow: Workflow | undefined
	readonly directory: string | undefined
	readonly slug: string | undefined
	readonly workspaceNowExecutionMode: 'daemon' | 'form'
	readonly loadState: WorkspaceConfigLoadState
	readonly effectiveWorkspaceConfig: EffectiveWorkspaceConfig | null
	readonly selection: RepoSelection
}

const deriveOf = (model: Model, form: FormSnapshot | null): Derived => {
	const effectiveWorkspaceConfig = model.loadState.status === 'ready' ? model.loadState.config : null
	return {
		isRemoteHost: model.isRemoteHost,
		workflow: form?.workflow,
		directory: form?.directory,
		slug: form?.slug,
		workspaceNowExecutionMode: getWorkspaceNowExecutionMode(model.daemonDrivenWorkspaceSetupEnabled),
		loadState: model.loadState,
		effectiveWorkspaceConfig,
		selection: repoSelectionOf(model.loadState, model.storedExclusions),
	}
}

const targetOf = (model: Model): RepoSelectionTarget => ({
	loadState: model.loadState,
	hostId: model.hostId,
	directory: model.form?.directory ?? '',
	selection: repoSelectionOf(model.loadState, model.storedExclusions),
})

class WorkspaceConfigCommandError extends Data.TaggedError('WorkspaceConfigCommandError')<{
	readonly cause: unknown
}> {}

// `handleWorkspaceTimingChange`: set the form value and the remembered preference, then ask the parent to persist it.
const ChangeWorkspaceTiming = Command.make(
	'app/new-task-form/ChangeWorkspaceTiming',
	{ args: { value: WorkspaceTimingSchema } },
	({ value }) =>
		Effect.sync(() => {
			const form = useNewTaskFormStore.getState().form
			if (!form) {
				return Component.noop
			}
			if (form.getValues('workflow') === 'oneshot' && value === 'later') {
				return Component.noop
			}
			form.setValue('workspaceTiming', value)
			useTaskSettingsStore.getState().setV2WorkspaceTiming(value)
			return SectionMessage.SucceededChangeWorkspaceTiming({ value })
		}),
)

// `handleOpenWorkspaceConfigInEditor`.
const OpenWorkspaceConfigInEditor = Command.make(
	'app/new-task-form/OpenWorkspaceConfigInEditor',
	{
		args: {
			directory: Schema.String,
			config: opaque<EffectiveWorkspaceConfig | null>(),
			defaultEditor: opaque<DefaultEditor>(),
		},
	},
	({ directory, config, defaultEditor }) => {
		if (!directory) {
			return Effect.succeed(Component.noop)
		}
		return Effect.tryPromise({
			try: () =>
				openWorkspaceConfigInEditor({
					directory,
					target: 'repo',
					previewContent: generateRepoConfigPreview(config ?? {}, null),
					editor: defaultEditor ?? undefined,
				}),
			catch: (cause) => new WorkspaceConfigCommandError({ cause }),
		}).pipe(
			Effect.catch((error) => Effect.logError('[WorkspaceSetupSection] Failed to open workspace config', error)),
			Effect.as(Component.noop),
		)
	},
)

// `handleResetWorkspaceConfigToDefaults`.
const ResetWorkspaceConfigToDefaults = Command.make(
	'app/new-task-form/ResetWorkspaceConfigToDefaults',
	{ args: { directory: Schema.String } },
	({ directory }) => {
		if (!directory) {
			return Effect.succeed(Component.noop)
		}
		return Effect.tryPromise({
			try: () =>
				Promise.all([
					writeWorkspaceConfig({
						directory,
						target: 'repo',
						content: JSON.stringify(
							{
								...WORKSPACE_CONFIG_DEFAULTS,
								repos: [DEFAULT_SINGLE_REPO_ENTRY],
							},
							null,
							2,
						),
					}),
					writeWorkspaceConfig({ directory, target: 'local', content: JSON.stringify({}, null, 2) }),
				]),
			catch: (cause) => new WorkspaceConfigCommandError({ cause }),
		}).pipe(
			Effect.andThen(invalidateWorkspaceConfig),
			Effect.matchEffect({
				onSuccess: () => Effect.sync(() => toast.success('Workspace config reset to defaults')),
				onFailure: (error) =>
					Effect.logError('[WorkspaceSetupSection] Failed to reset workspace config:', error).pipe(
						Effect.andThen(Effect.sync(() => toast.error('Failed to reset workspace config'))),
					),
			}),
			Effect.as(Component.noop),
		)
	},
)

// `handleRefreshWorkspaceConfig`.
const RefreshWorkspaceConfig = Command.make('app/new-task-form/RefreshWorkspaceConfig', {}, () =>
	invalidateWorkspaceConfig.pipe(Effect.as(Component.noop)),
)

const ToggleRepo = Command.make(
	'app/new-task-form/ToggleRepo',
	{ args: { target: opaque<RepoSelectionTarget>(), localPath: Schema.String } },
	({ target, localPath }) => toggleRepo(target, localPath).pipe(Effect.as(Component.noop)),
)

const SetAllReposSelected = Command.make(
	'app/new-task-form/SetAllReposSelected',
	{ args: { target: opaque<RepoSelectionTarget>(), selected: Schema.Boolean } },
	({ target, selected }) => setAllReposSelected(target, selected).pipe(Effect.as(Component.noop)),
)

const SetPrimaryLocalPath = Command.make(
	'app/new-task-form/SetPrimaryLocalPath',
	{ args: { directory: Schema.String, localPath: Schema.String } },
	({ directory, localPath }) => setPrimaryLocalPath(directory, localPath).pipe(Effect.as(Component.noop)),
)

const BUTTON_ACCENT = 'inline-flex items-center gap-1 text-xs text-accent hover:text-accent/80 transition-colors'
const BUTTON_MUTED =
	'inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors'

// Section component for workspace timing selection and workspace config UI: the workspace timing axis, config
// error/missing states, and repo selection. Draws a `contents` box around them, which React drew as a fragment.
//   WorkspaceSetupSection(h, { props: {}, onEmit: { RequestedConfigureWorkspaceWithAgent: () => msg, RequestedPersistAxisPreferences: ({ workspaceTiming }) => msg } })
export const WorkspaceSetupSection = Html.component({
	name: 'WorkspaceSetupSection',
	props: WorkspaceSetupSectionProps,
	model: SectionModel,
	message: SectionMessage,
	events: WorkspaceSetupSectionEvents,
}).make({
	init: () => ({
		form: readSnapshot(useNewTaskFormStore.getState().form),
		isSubmitting: useNewTaskFormStore.getState().submitState.isSubmitting,
		defaultEditor: useSettingsStore.getState().defaultEditor,
		daemonDrivenWorkspaceSetupEnabled: useSettingsStore.getState().daemonDrivenWorkspaceSetupEnabled,
		hostId: '',
		isRemoteHost: false,
		loadState: LOADING_STATE,
		storedExclusions: undefined,
		primaryLocalPath: null,
	}),
	update: {
		ChangedForm: ($, { form }) => $.evolve({ form }),
		ChangedSubmitting: ($, { isSubmitting }) => $.evolve({ isSubmitting }),
		ChangedDefaultEditor: ($, { defaultEditor }) => $.evolve({ defaultEditor }),
		ChangedDaemonDrivenWorkspaceSetup: ($, { enabled }) => $.evolve({ daemonDrivenWorkspaceSetupEnabled: enabled }),
		ChangedHost: ($, { hostId, isRemoteHost }) => $.evolve({ hostId, isRemoteHost }),
		ChangedLoadState: ($, { loadState }) => $.evolve({ loadState }),
		ChangedStoredExclusions: ($, { storedExclusions }) => $.evolve({ storedExclusions }),
		ChangedPrimaryLocalPath: ($, { primaryLocalPath }) => $.evolve({ primaryLocalPath }),
		PickedWorkspaceTiming: ($, { value }) => $.run(ChangeWorkspaceTiming.make({ value })),
		SucceededChangeWorkspaceTiming: ($, { value }) =>
			$.emit(WorkspaceSetupSectionEvents.RequestedPersistAxisPreferences({ workspaceTiming: value })),
		ClickedConfigureWithAgent: ($) => $.emit(WorkspaceSetupSectionEvents.RequestedConfigureWorkspaceWithAgent()),
		ClickedOpenInEditor: ($) =>
			$.run(
				OpenWorkspaceConfigInEditor.make({
					directory: $.model.form?.directory ?? '',
					config: $.model.loadState.status === 'ready' ? $.model.loadState.config : null,
					defaultEditor: $.model.defaultEditor,
				}),
			),
		ClickedRefresh: ($) => $.run(RefreshWorkspaceConfig.make({})),
		ClickedReset: ($) => $.run(ResetWorkspaceConfigToDefaults.make({ directory: $.model.form?.directory ?? '' })),
		ToggledRepo: ($, { localPath }) => $.run(ToggleRepo.make({ target: targetOf($.model), localPath })),
		SetAllSelected: ($, { selected }) => $.run(SetAllReposSelected.make({ target: targetOf($.model), selected })),
		SelectedPrimary: ($, { localPath }) =>
			$.run(SetPrimaryLocalPath.make({ directory: $.model.form?.directory ?? '', localPath })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'new-task-form',
			zustandStream(useNewTaskFormStore, (state) => state.form).pipe(
				Stream.switchMap(formStream),
				Stream.map((form) => SectionMessage.ChangedForm({ form })),
			),
		),
		Subscription.make(
			'new-task-form-submitting',
			zustandStream(useNewTaskFormStore, (state) => state.submitState.isSubmitting).pipe(
				Stream.map((isSubmitting) => SectionMessage.ChangedSubmitting({ isSubmitting })),
			),
		),
		Subscription.make(
			'default-editor',
			zustandStream(useSettingsStore, (state) => state.defaultEditor).pipe(
				Stream.map((defaultEditor) => SectionMessage.ChangedDefaultEditor({ defaultEditor })),
			),
		),
		Subscription.make(
			'daemon-driven-workspace-setup',
			zustandStream(useSettingsStore, (state) => state.daemonDrivenWorkspaceSetupEnabled).pipe(
				Stream.map((enabled) => SectionMessage.ChangedDaemonDrivenWorkspaceSetup({ enabled })),
			),
		),
		Subscription.make(
			'effective-host',
			effectiveHostStream().pipe(
				Stream.map(({ hostId, isRemoteHost }) => ({ hostId, isRemoteHost })),
				Stream.changesWith(
					(left, right) => left.hostId === right.hostId && left.isRemoteHost === right.isRemoteHost,
				),
				Stream.map(({ hostId, isRemoteHost }) => SectionMessage.ChangedHost({ hostId, isRemoteHost })),
			),
		),
		Subscription.make('workspace-config', [model.form?.directory ?? ''], ([directory]) =>
			workspaceConfigLoadStateStream(directory).pipe(
				Stream.map((loadState) => SectionMessage.ChangedLoadState({ loadState })),
			),
		),
		Subscription.make('stored-exclusions', [model.hostId, model.form?.directory ?? ''], ([hostId, directory]) =>
			storedRepoExclusionsStream(hostId, directory).pipe(
				Stream.map((storedExclusions) => SectionMessage.ChangedStoredExclusions({ storedExclusions })),
			),
		),
		Subscription.make('primary-local-path', [model.form?.directory ?? ''], ([directory]) =>
			primaryLocalPathStream(directory).pipe(
				Stream.map((primaryLocalPath) => SectionMessage.ChangedPrimaryLocalPath({ primaryLocalPath })),
			),
		),
	],
	view: (h, model) => {
		const form = model.form
		if (form === null) {
			return h.text('')
		}
		const derived = deriveOf(model, form)
		const { isRemoteHost, workflow, directory, slug, workspaceNowExecutionMode, effectiveWorkspaceConfig } = derived
		const { loadState, selection } = derived
		const { isSubmitting, daemonDrivenWorkspaceSetupEnabled, primaryLocalPath } = model
		const { excludedLocalPaths } = selection

		// Derive workspace config state
		const workspaceConfigError =
			loadState.status === 'error' ? { file: loadState.file, message: loadState.message } : null
		const workspaceConfigMissing = loadState.status === 'missing'
		const worktreeOptionsDisabled = !isRemoteHost && loadState.isInsideGitRepository === false
		const displayedWorkspaceTiming = worktreeOptionsDisabled ? 'never' : form.workspaceTiming

		// Compute workspace eligibility
		const workspaceNowEligibility = checkWorkspaceNowEligibility({
			isRemoteHost,
			isTauri: isTauri() || isElectron(),
			config: loadState.status === 'loading' ? null : effectiveWorkspaceConfig,
			executionMode: workspaceNowExecutionMode,
		})
		const workspaceNowEligible = workspaceNowEligibility.eligible
		const workspaceNowIneligibleReason = workspaceNowEligibility.reason

		const workspaceTimingOptions = getWorkspaceTimingOptions(
			isRemoteHost,
			workflow ?? 'freeform',
			workspaceNowExecutionMode,
		).map((option) =>
			worktreeOptionsDisabled && option.value !== 'never'
				? { ...option, disabledReason: 'The selected directory is not inside a Git repository.' }
				: option,
		)

		// Show config state for every Now flow that can read config on this native app.
		const showWorkspaceConfigError = displayedWorkspaceTiming === 'now' && !!workspaceConfigError
		const showMissingWorkspaceConfig = displayedWorkspaceTiming === 'now' && workspaceConfigMissing
		const needsWorkspaceConfig =
			displayedWorkspaceTiming === 'now' &&
			!workspaceNowEligible &&
			effectiveWorkspaceConfig !== null &&
			!showWorkspaceConfigError &&
			!showMissingWorkspaceConfig
		const showWorkspaceConfigWarning = needsWorkspaceConfig

		// Show workspace summary when Now is selected and config is ready
		const showWorkspaceSummary =
			displayedWorkspaceTiming === 'now' && workspaceNowEligible && effectiveWorkspaceConfig !== null
		const selectedWorkspaceRepos =
			effectiveWorkspaceConfig?.repos.filter((repo) => !excludedLocalPaths.has(repo.localPath)) ?? []
		const selectedWorkspaceRepoCount = selectedWorkspaceRepos.length
		const showNoReposSelectedMessage =
			showWorkspaceSummary &&
			(effectiveWorkspaceConfig?.repos.length ?? 0) > 1 &&
			selectedWorkspaceRepoCount === 0

		// Primary repo: per-task override wins; otherwise the config-marked primary
		// (only when unambiguous). Single-repo selections are implicitly primary.
		const configPrimaryLocalPaths = (effectiveWorkspaceConfig?.repos ?? [])
			.filter((repo) => repo.primary)
			.map((repo) => repo.localPath)
		const soleConfigPrimaryLocalPath = configPrimaryLocalPaths[0]
		const displayPrimaryLocalPath =
			primaryLocalPath ??
			(configPrimaryLocalPaths.length === 1 && soleConfigPrimaryLocalPath !== undefined
				? soleConfigPrimaryLocalPath
				: null)
		const selectedPrimaryCount = applyPrimaryRepoSelection(selectedWorkspaceRepos, primaryLocalPath).filter(
			(repo) => repo.primary,
		).length
		const showSelectPrimaryMessage =
			showWorkspaceSummary &&
			!showNoReposSelectedMessage &&
			selectedWorkspaceRepoCount > 1 &&
			selectedPrimaryCount !== 1

		const workspaceConfigWarningMessage = getWorkspaceConfigWarningMessage(
			workspaceNowIneligibleReason,
			effectiveWorkspaceConfig,
			directory,
		)

		const openInEditorButton = (class_: string) =>
			h.button
				.attr('type', 'button')
				.class(class_)
				.on('click', () => SectionMessage.ClickedOpenInEditor())
				.children(Icon(h, 'ExternalLink', ExternalLink, { class: 'size-3' }), 'Open in editor')
		const configureWithAgentButton = (class_: string) =>
			h.button
				.attr('type', 'button')
				.class(class_)
				.on('click', () => SectionMessage.ClickedConfigureWithAgent())
				.children(Icon(h, 'Bot', Bot, { class: 'size-3' }), 'Configure with agent')
		const refreshButton = h.button
			.attr('type', 'button')
			.class(BUTTON_MUTED)
			.on('click', () => SectionMessage.ClickedRefresh())
			.children(Icon(h, 'RefreshCw', RefreshCw, { class: 'size-3' }), 'Refresh')
		const warningIcon = () =>
			Icon(h, 'AlertTriangle', TriangleAlert, { class: 'size-4' }).style({ color: 'var(--terminal-warning)' })

		return h.div.class('contents').children(
			// Worktree timing axis
			AxisSelector(h, {
				label: 'Worktree(s)',
				options: workspaceTimingOptions,
				selected: displayedWorkspaceTiming ?? 'later',
				onSelect: (value) => SectionMessage.PickedWorkspaceTiming({ value }),
				disabled: isSubmitting,
			}),

			// Workspace config parse error
			showWorkspaceConfigError &&
				workspaceConfigError &&
				h.div
					.class('rounded-lg border border-dashed border-destructive/40 bg-destructive/5 px-4 py-3')
					.children(
						h.div.class('flex items-start gap-3').children(
							h.div
								.class('rounded-md bg-destructive/10 p-2 mt-0.5')
								.children(
									Icon(h, 'FileExclamationPoint', FileWarning, { class: 'size-4 text-destructive' }),
								),
							h.div.class('flex-1 space-y-1.5').children(
								h.p.class('text-sm font-medium text-destructive').children('Invalid workspace config'),
								h.p
									.class('text-xs text-muted-foreground')
									.children(
										h.span.class('font-mono text-foreground').children(workspaceConfigError.file),
										' could not be parsed: ',
										workspaceConfigError.message,
									),
								h.div.class('flex flex-wrap items-center gap-3 pt-1').children(
									openInEditorButton(BUTTON_ACCENT),
									refreshButton,
									h.button
										.attr('type', 'button')
										.class(BUTTON_MUTED)
										.on('click', () => SectionMessage.ClickedReset())
										.children('Reset to defaults'),
								),
							),
						),
					),

			// Missing workspace config
			showMissingWorkspaceConfig &&
				h.div
					.class('rounded-lg border border-dashed border-muted-foreground/25 px-4 py-3')
					.children(
						h.div
							.class('flex items-start gap-3')
							.children(
								h.div.class('rounded-md bg-muted p-2 mt-0.5').children(warningIcon()),
								h.div
									.class('flex-1 space-y-1.5')
									.children(
										h.p.class('text-sm font-medium').children('No workspace config found'),
										h.p
											.class('text-xs text-muted-foreground')
											.children(
												'Create ',
												h.span
													.class('font-mono text-foreground')
													.children('.humanlayer/workspace.json'),
												' in',
												' ',
												directory || 'this directory',
												' to use worktree setup now.',
											),
										h.div
											.class('flex flex-wrap items-center gap-3 pt-1')
											.children(
												openInEditorButton(BUTTON_MUTED),
												configureWithAgentButton(BUTTON_ACCENT),
											),
									),
							),
					),

			// Worktree config warning
			showWorkspaceConfigWarning &&
				h.div
					.class('rounded-lg border border-dashed border-muted-foreground/25 px-4 py-3')
					.children(
						h.div
							.class('flex items-start gap-3')
							.children(
								h.div.class('rounded-md bg-muted p-2 mt-0.5').children(warningIcon()),
								h.div
									.class('flex-1 space-y-1.5')
									.children(
										h.p.class('text-sm font-medium').children('Configure worktree'),
										h.p
											.class('text-xs text-muted-foreground')
											.children(workspaceConfigWarningMessage),
										configureWithAgentButton(`${BUTTON_ACCENT} mt-0.5`),
									),
							),
					),

			// Worktree summary - shown when Now is selected and config is ready
			showWorkspaceSummary &&
				effectiveWorkspaceConfig &&
				h.div.class('rounded-lg border border-muted-foreground/25 px-4 py-3 space-y-2').children(
					h.div
						.class('flex items-center justify-between')
						.children(
							h.p.class('text-sm font-medium').children('Worktree setup'),
							h.div
								.class('flex items-center gap-3')
								.children(
									configureWithAgentButton(BUTTON_ACCENT),
									openInEditorButton(BUTTON_MUTED),
									refreshButton,
								),
						),
					daemonDrivenWorkspaceSetupEnabled &&
						h.p
							.class('text-xs text-muted-foreground')
							.children(
								'The daemon will run repository setup after task creation. Setup progress will continue on the task page.',
							),
					h.div.class('grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs').children(
						h.span.class('text-muted-foreground').children('Target'),
						h.span.class('font-mono truncate').children(
							interpolateTemplate(effectiveWorkspaceConfig.pathTemplate, {
								TASKSLUG: slug || 'task-slug',
								REPOBASENAME: repoBasename('.', directory ?? ''),
							}),
						),
						h.span.class('text-muted-foreground').children('Branch'),
						h.span.class('font-mono').children(
							interpolateTemplate(effectiveWorkspaceConfig.branchTemplate, {
								TASKSLUG: slug || 'task-slug',
							}),
						),
					),
					effectiveWorkspaceConfig.repos.length > 0 &&
						RepoSelectionList(h, {
							props: {
								repos: effectiveWorkspaceConfig.repos,
								excludedLocalPaths,
								selectedDirectory: directory ?? '',
								primaryLocalPath: displayPrimaryLocalPath,
							},
							onEmit: {
								ToggledRepo: ({ localPath }) => SectionMessage.ToggledRepo({ localPath }),
								SetAllSelected: ({ selected }) => SectionMessage.SetAllSelected({ selected }),
								SelectedPrimary: ({ localPath }) => SectionMessage.SelectedPrimary({ localPath }),
							},
						}),
					showNoReposSelectedMessage &&
						h.p
							.class(
								'rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive',
							)
							.children('Select at least one repository to create worktrees now.'),
					showSelectPrimaryMessage &&
						h.p
							.class(
								'rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive',
							)
							.children(
								'Select a primary repository. Sessions launch there by default, and Claude settings / MCP configuration follow the launch repo.',
							),
				),
		)
	},
})
