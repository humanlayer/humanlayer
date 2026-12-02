import { Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { type FuzzyMatch, fuzzySearch, highlightMatches } from '@humanlayer/ui/lib/fuzzy-search'
import { cn } from '@humanlayer/ui/lib/utils'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Queue, Schema, Stream } from 'effect'
import { File, FileText, Folder, LoaderCircle } from 'lucide'

import { queryStream } from '@/effect-ui/query.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { taskArtifactsStream } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { type FileMatch, fuzzySearchFiles, isPathLikeQuery, searchPathQuery } from '@/integrations/desktop/filesystem'

// A fuzzy search ranks by score, so the best matches come first and a short
// list is enough. A listing has no such order: it is directories first, then
// alphabetical. A short list there would show only directories in a folder that
// holds many, hiding every file behind a cut the user cannot rank around.
export const FUZZY_RESULT_LIMIT = 20
export const PATH_RESULT_LIMIT = 100

export interface FileMentionDropdownRef {
	onKeyDown: (props: { event: KeyboardEvent }) => boolean
}

// `useDebounce(query, 150)`.
const DEBOUNCE = '150 millis'

// The `ref` of the React component: the owner makes `{ current: null }` and passes the same object on every render. While the list is drawn the dropdown sets `current` to its key handler, and clears it when the list goes away, as `useImperativeHandle` did. The owner's tiptap `onKeyDown` calls `handle.current?.onKeyDown({ event }) ?? false`.
export interface FileMentionKeyHandle {
	current: FileMentionDropdownRef | null
}

export const FileMentionDropdownProps = Schema.Struct({
	query: Schema.String,
	taskId: Schema.NullOr(Schema.String),
	/** Absolute working directory path for file search */
	workingDirectory: Schema.optional(Schema.NullOr(Schema.String)),
	/** When true, hide the Files section (no filesystem access) */
	isHostOffline: Schema.optional(Schema.Boolean),
	/** When true, file search is not available (remote host) */
	isRemoteHost: Schema.optional(Schema.Boolean),
	// The React `continueQuery` being given: choosing a directory of a typed path then descends into it.
	canContinueQuery: Schema.optional(Schema.Boolean),
	keyHandle: opaque<FileMentionKeyHandle>(),
})
type Props = typeof FileMentionDropdownProps.Type

export const FileMentionDropdownEvents = UiSchema.TaggedEnum({
	// `command(item)`.
	Picked: {
		id: Schema.String,
		label: Schema.String,
		isDirectory: Schema.Boolean,
		isArtifact: Schema.Boolean,
	},
	// `continueQuery(text)`: replaces the mention being typed and keeps the dropdown open.
	RequestedContinueQuery: { text: Schema.String },
})
export type FileMentionDropdownEvents = typeof FileMentionDropdownEvents.Type

export const FileMentionDropdownMessage = UiSchema.TaggedEnum({
	ChangedArtifacts: { artifacts: opaque<TaskArtifact[]>() },
	SettledQuery: { query: Schema.String },
	ChangedFileSearch: { result: opaque<QueryObserverResult<FileMatch[]>>() },
	MovedSelection: { index: Schema.Number },
	RequestedPick: { index: Schema.Number },
})

type Message = typeof FileMentionDropdownMessage.Type

const FileMentionDropdownModel = Schema.Struct({
	// Co-located with the query it belongs to: when the query changes, the selected index reads as 0.
	nav: Schema.Struct({ query: Schema.String, index: Schema.Number }),
	artifacts: opaque<TaskArtifact[]>(),
	debouncedQuery: Schema.String,
	// The last results the search delivered: shown while the next search is in flight (`keepPreviousData`).
	fileMatches: opaque<FileMatch[]>(),
	isFetching: Schema.Boolean,
})
type Model = typeof FileMentionDropdownModel.Type

const KeyAction = UiSchema.TaggedEnum({ Moved: { index: Schema.Number }, Picked: { index: Schema.Number } })
type KeyAction = typeof KeyAction.Type

// The key handler of the React component, while its list is drawn. It reads the latest args, and reports what the keys did.
const TrackFileMentionKeys = Mount.makeStream(
	'TrackFileMentionKeys',
	{
		args: {
			handle: opaque<FileMentionKeyHandle>(),
			selectedIndex: Schema.Number,
			totalResults: Schema.Number,
		},
	},
	(node: HTMLElement, args, changes) =>
		Stream.callback<KeyAction>(
			Effect.fnUntraced(function* (queue) {
				let latest = args
				const scrollTo = (index: number) => {
					node.querySelectorAll(':scope > button')[index]?.scrollIntoView({
						block: 'nearest',
						behavior: 'smooth',
					})
				}
				const onKeyDown = ({ event }: { event: KeyboardEvent }) => {
					const { totalResults, selectedIndex } = latest
					if (totalResults === 0) {
						return false
					}
					if (event.key === 'ArrowUp') {
						event.preventDefault()
						const index = (selectedIndex - 1 + totalResults) % totalResults
						Queue.offerUnsafe(queue, KeyAction.Moved({ index }))
						scrollTo(index)
						return true
					}
					if (event.key === 'ArrowDown') {
						event.preventDefault()
						const index = (selectedIndex + 1) % totalResults
						Queue.offerUnsafe(queue, KeyAction.Moved({ index }))
						scrollTo(index)
						return true
					}
					if (event.key === 'Enter') {
						event.preventDefault()
						Queue.offerUnsafe(queue, KeyAction.Picked({ index: selectedIndex }))
						return true
					}
					return false
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						args.handle.current = { onKeyDown }
					}),
					() =>
						Effect.sync(() => {
							if (args.handle.current?.onKeyDown === onKeyDown) {
								args.handle.current = null
							}
						}),
				)
				yield* Stream.runForEach(changes, (next) =>
					Effect.sync(() => {
						latest = next
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

interface Derived {
	readonly filteredArtifacts: FuzzyMatch[]
	readonly fileResults: FileMatch[]
	readonly isPathQuery: boolean
	readonly isListingTruncated: boolean
	readonly showFilesSection: boolean
	readonly fileSearchEnabled: boolean
	readonly isFileSearchLoading: boolean
	readonly totalResults: number
	readonly selectedIndex: number
}

// What the React component computed on every render, from its state and props.
const derive = (model: Model, props: Props): Derived => {
	const { query, workingDirectory, isHostOffline, isRemoteHost } = props
	const { artifacts, debouncedQuery } = model

	// Fuzzy filter artifacts by query
	const filteredArtifacts =
		query && artifacts.length > 0
			? fuzzySearch(artifacts, query, {
					keys: ['file_name'],
					threshold: 0.01,
					minMatchCharLength: 1,
				})
			: artifacts.map((a) => ({
					score: 1,
					indices: [],
					item: a,
					matches: [],
				}))

	// An absolute or `~` path query lists a directory on the host instead of fuzzy-searching the working directory.
	const canSearchFiles = !isHostOffline && !isRemoteHost
	const isPathQuery = isPathLikeQuery(debouncedQuery)
	// The live query decides what the section shows; the debounced one decides what is fetched.
	const isPathQueryPending = isPathLikeQuery(query)
	const showFilesSection = canSearchFiles && (!!workingDirectory || isPathQuery || isPathQueryPending)
	const fileSearchEnabled = canSearchFiles && !!debouncedQuery && (isPathQuery || !!workingDirectory)
	// Clear results entirely when search is disabled so stale results never leak through.
	const allFileResults = fileSearchEnabled ? model.fileMatches : []
	// One extra row was fetched purely to detect a cut.
	const isListingTruncated = isPathQuery && allFileResults.length > PATH_RESULT_LIMIT
	const fileResults = isListingTruncated ? allFileResults.slice(0, PATH_RESULT_LIMIT) : allFileResults

	const totalResults = filteredArtifacts.length + fileResults.length
	// Clamp to valid range so a stale index after results change is never out of bounds.
	const selectedIndex =
		totalResults > 0 ? Math.min(model.nav.query === query ? model.nav.index : 0, totalResults - 1) : 0

	const isFileSearchLoading =
		(fileSearchEnabled && model.isFetching) || (showFilesSection && !!query && query !== debouncedQuery)

	return {
		filteredArtifacts,
		fileResults,
		isPathQuery,
		isListingTruncated,
		showFilesSection,
		fileSearchEnabled,
		isFileSearchLoading,
		totalResults,
		selectedIndex,
	}
}

const fileSearchStream = (input: {
	readonly isPathQuery: boolean
	readonly debouncedQuery: string
	readonly workingDirectory: string | null
	readonly enabled: boolean
}) =>
	queryStream({
		// A path query reads no working directory, so it must not be keyed by one.
		queryKey: input.isPathQuery
			? ['listPathQuery', input.debouncedQuery]
			: ['fuzzySearchFiles', input.workingDirectory, input.debouncedQuery],
		queryFn: () =>
			input.isPathQuery
				? searchPathQuery(input.debouncedQuery, PATH_RESULT_LIMIT + 1)
				: fuzzySearchFiles(input.debouncedQuery, [input.workingDirectory ?? ''], FUZZY_RESULT_LIMIT),
		enabled: input.enabled,
	})

const SECTION_TITLE_CLASS = 'px-3 py-1 text-xs font-medium text-muted-foreground uppercase tracking-wider'

const HighlightedSegments = <Msg>(h: Html.H<Msg>, segments: ReadonlyArray<{ text: string; highlighted: boolean }>) =>
	segments.map((seg, i) =>
		h.span
			.key(String(i))
			.class(cn(seg.highlighted && 'bg-accent/40 font-medium'))
			.children(seg.text),
	)

const entryButtonClass = (selected: boolean) =>
	cn(
		'group w-full flex items-center gap-2 px-2 py-1 text-sm text-left hover:bg-accent hover:text-background',
		selected && 'bg-accent text-background',
	)

const entryIconClass = (selected: boolean) =>
	cn('h-4 w-4 flex-shrink-0 text-[var(--terminal-accent)] group-hover:text-background', selected && 'text-background')

const FileMentionDropdownDef = Html.component({
	name: 'FileMentionDropdown',
	props: FileMentionDropdownProps,
	model: FileMentionDropdownModel,
	message: FileMentionDropdownMessage,
	events: FileMentionDropdownEvents,
})

// The dropdown of the `@` mention: the task's artifacts and the files of the working directory (or of a typed path).
// Draw it as `FileMentionDropdown(h, { props: { query, taskId, workingDirectory?, isHostOffline?, isRemoteHost?, canContinueQuery?, keyHandle }, onEmit: { Picked, RequestedContinueQuery } })`.
// `keyHandle` is the React `ref`: `{ current: null }`, made once by the owner and passed on every render. The owner's suggestion `onKeyDown` forwards the keys to `keyHandle.current?.onKeyDown({ event }) ?? false`.
// `canContinueQuery` stands for the React `continueQuery` being given. A render that changes `taskId` should re-key the child, so the artifacts start over.
export const FileMentionDropdown = FileMentionDropdownDef.make({
	init: ($) => ({
		nav: { query: $.props.query, index: 0 },
		artifacts: [],
		debouncedQuery: $.props.query,
		fileMatches: [],
		isFetching: false,
	}),
	update: {
		ChangedArtifacts: ($, { artifacts }) => $.evolve({ artifacts }),
		SettledQuery: ($, { query }) => $.evolve({ debouncedQuery: query }),
		// `keepPreviousData`: a search that has not answered yet shows the last answer.
		ChangedFileSearch: ($, { result }) =>
			$.evolve({
				fileMatches: result.status === 'pending' ? $.model.fileMatches : (result.data ?? []),
				isFetching: result.isFetching,
			}),
		MovedSelection: ($, { index }) => $.evolve({ nav: { query: $.props.query, index } }),
		RequestedPick: ($, { index }) => {
			const derived = derive($.model, $.props)
			const artifactCount = derived.filteredArtifacts.length
			if (index < artifactCount) {
				const selected = derived.filteredArtifacts[index]
				if (!selected) {
					return $.model
				}
				// SAFETY: fuzzySearch returns the items it was given, and the Model's artifacts are TaskArtifacts.
				const artifact = selected.item as TaskArtifact
				const path = `.humanlayer/tasks/${artifact.task_slug}/${artifact.file_name}`
				return $.emit(
					FileMentionDropdownEvents.Picked({
						id: `@${path}`,
						label: artifact.file_name,
						isDirectory: false,
						isArtifact: true,
					}),
				)
			}
			const file = derived.fileResults[index - artifactCount]
			if (!file) {
				return $.model
			}
			// Choosing a directory while typing a path descends into it rather than mentioning it.
			if (derived.isPathQuery && file.is_directory && $.props.canContinueQuery === true) {
				return $.emit(FileMentionDropdownEvents.RequestedContinueQuery({ text: `${file.path}/` }))
			}
			return $.emit(
				FileMentionDropdownEvents.Picked({
					id: `@${file.path}`,
					label: file.display_path,
					isDirectory: file.is_directory,
					isArtifact: false,
				}),
			)
		},
	},
	subscriptions: ({ props, model }) => {
		const derived = derive(model, props)
		return [
			Subscription.make('task-artifacts', [props.taskId ?? ''], ([taskId]) =>
				taskArtifactsStream(taskId).pipe(
					Stream.map((artifacts) => FileMentionDropdownMessage.ChangedArtifacts({ artifacts })),
				),
			),
			Subscription.make('debounce-query', [props.query], ([query]) =>
				Stream.fromEffect(Effect.sleep(DEBOUNCE).pipe(Effect.as(query))).pipe(
					Stream.map((settled) => FileMentionDropdownMessage.SettledQuery({ query: settled })),
				),
			),
			Subscription.make(
				'file-search',
				[derived.isPathQuery, model.debouncedQuery, props.workingDirectory ?? null, derived.fileSearchEnabled],
				([isPathQuery, debouncedQuery, workingDirectory, enabled]) =>
					fileSearchStream({ isPathQuery, debouncedQuery, workingDirectory, enabled }).pipe(
						Stream.map((result) => FileMentionDropdownMessage.ChangedFileSearch({ result })),
					),
			),
		]
	},
	view: (h, model) => {
		const { taskId, isHostOffline, isRemoteHost, keyHandle } = h.props
		const derived = derive(model, h.props)
		const { filteredArtifacts, fileResults, showFilesSection, isFileSearchLoading, totalResults, selectedIndex } =
			derived

		if (totalResults === 0 && !taskId && !showFilesSection) {
			return h.div
				.class('px-3 py-2 text-sm text-muted-foreground')
				.children('No task selected: artifacts unavailable')
		}

		if (totalResults === 0 && !isFileSearchLoading) {
			return h.div.class('px-3 py-2 text-sm text-muted-foreground').children('No matches found')
		}

		const artifactEntries = filteredArtifacts.map((match, index) => {
			// SAFETY: fuzzySearch returns the items it was given, and the Model's artifacts are TaskArtifacts.
			const artifact = match.item as TaskArtifact
			const nameIndices = match.matches.find((m) => m.key === 'file_name')?.indices ?? []
			const highlighted = nameIndices.length > 0 ? highlightMatches(artifact.file_name, nameIndices) : null
			const selected = index === selectedIndex

			return h.button
				.key(artifact.id)
				.attr('type', 'button')
				.class(entryButtonClass(selected))
				.on('mouseenter', FileMentionDropdownMessage.MovedSelection({ index }))
				.on('click', FileMentionDropdownMessage.RequestedPick({ index }))
				.children(
					Icon(h, 'FileText', FileText, { class: entryIconClass(selected) }),
					h.span
						.class('truncate')
						.children(highlighted ? HighlightedSegments(h, highlighted) : artifact.file_name),
				)
		})

		const fileEntries = fileResults.map((file, fileIdx) => {
			const index = filteredArtifacts.length + fileIdx
			const basename = file.path.split('/').pop() ?? file.path
			const basenameIndices = file.matched_indexes
				.filter((i) => i >= file.path.length - basename.length)
				.map((i) => i - (file.path.length - basename.length))
			const highlighted = basenameIndices.length > 0 ? highlightMatches(basename, basenameIndices) : null
			const selected = index === selectedIndex

			return h.button
				.key(file.path)
				.attr('type', 'button')
				.class(entryButtonClass(selected))
				.on('mouseenter', FileMentionDropdownMessage.MovedSelection({ index }))
				.on('click', FileMentionDropdownMessage.RequestedPick({ index }))
				.children(
					file.is_directory
						? Icon(h, 'Folder', Folder, { class: entryIconClass(selected) })
						: Icon(h, 'File', File, { class: entryIconClass(selected) }),
					h.span
						.class('truncate')
						.children(
							highlighted
								? [
										file.display_path.substring(0, file.display_path.length - basename.length),
										...HighlightedSegments(h, highlighted),
									]
								: file.display_path,
						),
				)
		})

		const separatedClass = (base: string) =>
			cn(base, filteredArtifacts.length > 0 && 'border-t border-border mt-1 pt-1')

		return h.div
			.class('max-h-[360px] overflow-y-auto flex flex-col')
			.onMount(
				TrackFileMentionKeys({ handle: keyHandle, selectedIndex, totalResults }).pipe(
					Mount.map((action) =>
						KeyAction.match(action, {
							Moved: ({ index }): Message => FileMentionDropdownMessage.MovedSelection({ index }),
							Picked: ({ index }): Message => FileMentionDropdownMessage.RequestedPick({ index }),
						}),
					),
				),
			)
			.children(
				// Artifacts Section
				filteredArtifacts.length > 0
					? h.div.key('artifacts-title').class(SECTION_TITLE_CLASS).children('Artifacts')
					: null,
				...artifactEntries,
				// Files Section
				showFilesSection
					? h.div.key('files-title').class(separatedClass(SECTION_TITLE_CLASS)).children('Files')
					: null,
				showFilesSection && isFileSearchLoading
					? h.div
							.key('files-loading')
							.class('flex items-center gap-2 px-3 py-1.5 text-sm text-muted-foreground')
							.children(
								Icon(h, 'LoaderCircle', LoaderCircle, { class: 'h-3 w-3 animate-spin' }),
								'Searching…',
							)
					: null,
				showFilesSection && !isFileSearchLoading && fileResults.length === 0 && h.props.query
					? h.div
							.key('files-empty')
							.class('px-3 py-1.5 text-sm text-muted-foreground')
							.children('No files found')
					: null,
				// Results are empty whenever the section is hidden.
				...fileEntries,
				showFilesSection && derived.isListingTruncated
					? h.div
							.key('files-truncated')
							.class('px-3 py-1.5 text-xs text-muted-foreground italic')
							.children('More entries than shown. Type more of the name to narrow the list.')
					: null,
				// Remote host message
				isRemoteHost && !isHostOffline
					? h.div
							.key('remote-host')
							.class(
								cn(
									'px-3 py-1.5 text-xs text-muted-foreground italic',
									filteredArtifacts.length > 0 && 'border-t border-border mt-1 pt-1',
								),
							)
							.children('File search is not available for remote hosts')
					: null,
				// Host offline message
				isHostOffline
					? h.div
							.key('host-offline')
							.class(
								cn(
									'px-3 py-1.5 text-xs text-muted-foreground italic',
									filteredArtifacts.length > 0 && 'border-t border-border mt-1 pt-1',
								),
							)
							.children('Host offline: file search unavailable')
					: null,
			)
	},
})
