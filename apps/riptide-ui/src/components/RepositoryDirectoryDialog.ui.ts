import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	deriveRepositoryPlacement,
	joinPortablePath,
	normalizePortablePath,
} from '@humanlayer/db/utils/repository-directory'
import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/react-query'
import { Effect, Schema, Stream } from 'effect'
import { CircleCheck, CircleX, FolderGit2, LoaderCircle, RefreshCw } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { queryStream, readQueryClient } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { validateDirectoryExists } from '@/integrations/tauri/filesystem'

import { DirectorySearchInputWithFilesystem } from './DirectorySearchInputWithFilesystem.ui'

export type RepositoryCheck = { path: string; valid: boolean; error?: string }

export function repositoryName(path: string): string {
	return path.replaceAll('\\', '/').split('/').filter(Boolean).at(-1) ?? path
}

const DEBOUNCE = '300 millis'

const SCOPES = [HOTKEY_SCOPES.REPOSITORY_DIRECTORY_DIALOG]

const dialogStyle = { width: 'min(92vw, 64rem)', maxWidth: 'min(92vw, 64rem)' }

// The query a result belongs to, so a result that arrives for older paths is not shown for the current ones.
interface RepositoryChecks {
	readonly key: string
	readonly query: QueryObserverResult<RepositoryCheck[]>
}

export const RepositoryDirectoryDialogProps = Schema.Struct({
	open: Schema.Boolean,
	workspaceSpec: opaque<WorkspaceSpec>(),
	hostId: Schema.String,
	hostName: Schema.optional(Schema.NullOr(Schema.String)),
	isColocated: Schema.Boolean,
	initialDirectory: Schema.optional(Schema.String),
})

export const RepositoryDirectoryDialogEvents = UiSchema.TaggedEnum({
	// `onContinue(repositoryDirectory)`.
	Continued: { repositoryDirectory: Schema.String },
	// `onCancel()`.
	Cancelled: {},
})

const RepositoryDirectoryDialogMessage = UiSchema.TaggedEnum({
	UpdatedDirectory: { value: Schema.String },
	ChangedDebouncedPaths: { paths: Schema.Array(Schema.String) },
	ChangedChecks: { checks: opaque<RepositoryChecks>() },
	ClickedCheckAgain: {},
	ClickedCancel: {},
	ClickedContinue: {},
	PressedContinueShortcut: {},
	PressedEscape: {},
	RequestedCloseRepositoryDialog: {},
})

const checksKeyOf = (hostId: string, paths: ReadonlyArray<string>) => JSON.stringify([hostId, paths])

const checksQueryKeyOf = (hostId: string, paths: ReadonlyArray<string>) =>
	['repository-location-checks', hostId, paths] as const

const pathsOf = (json: string): ReadonlyArray<string> => {
	const parsed: unknown = JSON.parse(json)
	return Array.isArray(parsed) ? parsed.filter((path): path is string => typeof path === 'string') : []
}

const normalizedDirectoryOf = (repositoryDirectory: string): string => {
	try {
		return repositoryDirectory.trim() ? normalizePortablePath(repositoryDirectory) : ''
	} catch {
		return ''
	}
}

const derive = (workspaceSpec: WorkspaceSpec, repositoryDirectory: string) => {
	const placement = deriveRepositoryPlacement(workspaceSpec)
	const isSingleRepository = workspaceSpec.repos.length === 1
	const normalizedDirectory = normalizedDirectoryOf(repositoryDirectory)
	const expectedPaths = ((): string[] => {
		if (!normalizedDirectory) {
			return placement.repositories.map(() => '')
		}
		if (isSingleRepository) {
			const repository = placement.repositories[0]
			if (!repository) {
				return ['']
			}
			const expectedName = repositoryName(repository.creatorPath)
			const selectedName = repositoryName(normalizedDirectory)
			return [
				selectedName === expectedName
					? normalizedDirectory
					: joinPortablePath(normalizedDirectory, expectedName),
			]
		}
		return placement.repositories.map((repository) =>
			joinPortablePath(normalizedDirectory, repository.relativePath),
		)
	})()
	return { placement, isSingleRepository, normalizedDirectory, expectedPaths }
}

// `useQuery({ queryKey: ['repository-location-checks', hostId, paths], queryFn, enabled, staleTime: 0, retry: false })`.
const checksStream = (hostId: string, paths: ReadonlyArray<string>, enabled: boolean) =>
	queryStream<RepositoryCheck[]>({
		queryKey: checksQueryKeyOf(hostId, paths),
		queryFn: async (): Promise<RepositoryCheck[]> =>
			Promise.all(
				paths.map(async (path) => {
					const result = await validateDirectoryExists(path)
					const check: RepositoryCheck = { path, valid: result.valid }
					if (result.error) {
						check.error = result.error
					}
					return check
				}),
			),
		enabled,
		staleTime: 0,
		retry: false,
	}).pipe(Stream.map((query): RepositoryChecks => ({ key: checksKeyOf(hostId, paths), query })))

// `checksQuery.refetch()`.
const RefetchChecks = Command.make(
	'app/repository-directory-dialog/RefetchChecks',
	{ args: { hostId: Schema.String, paths: Schema.Array(Schema.String) } },
	({ hostId, paths }) =>
		Effect.promise(() =>
			readQueryClient().refetchQueries({ queryKey: checksQueryKeyOf(hostId, paths), exact: true }),
		).pipe(Effect.as(Component.noop)),
)

const confirmShortcut = () =>
	typeof navigator !== 'undefined' && navigator.platform.includes('Mac') ? '⌘+Enter' : 'Ctrl+Enter'

const RepositoryAvailability = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly isColocated: boolean
		readonly hasDirectory: boolean
		readonly isChecking: boolean
		readonly check: RepositoryCheck | undefined
	},
) => {
	if (!input.isColocated) {
		return h.span.class('text-muted-foreground').children('Checked at launch')
	}
	if (!input.hasDirectory) {
		return h.span.class('text-muted-foreground').children('Waiting for location')
	}
	if (input.isChecking) {
		return h.span
			.class('inline-flex items-center gap-1.5 text-muted-foreground')
			.children(Icon(h, 'LoaderCircle', LoaderCircle, { class: 'h-3.5 w-3.5 animate-spin' }), ' Checking')
	}
	if (input.check?.valid) {
		return h.span
			.class('inline-flex items-center gap-1.5')
			.style({ color: 'var(--terminal-success)' })
			.children(Icon(h, 'CircleCheck', CircleCheck, { class: 'h-3.5 w-3.5' }), ' Found')
	}
	return h.span
		.attrs({ title: input.check?.error })
		.class('inline-flex items-center gap-1.5 text-destructive')
		.children(Icon(h, 'CircleX', CircleX, { class: 'h-3.5 w-3.5' }), ' Not found')
}

// Asks where a task's repositories live on this host, and checks the places the choice implies.
// Draw it as `RepositoryDirectoryDialog(h, { props: { open, workspaceSpec, hostId, hostName?, isColocated, initialDirectory? }, onEmit: { Continued: ({ repositoryDirectory }) => msg, Cancelled: () => msg } })`.
// Only the footer buttons, Escape through the hotkey and the close button cancel it: outside press and the dialog's own Escape do not.
export const RepositoryDirectoryDialog = Html.component({
	name: 'RepositoryDirectoryDialog',
	props: RepositoryDirectoryDialogProps,
	model: Schema.Struct({
		repositoryDirectory: Schema.String,
		// `useDebounce(expectedPaths, 300)`.
		debouncedExpectedPaths: Schema.Array(Schema.String),
		checks: opaque<RepositoryChecks | undefined>(),
	}),
	message: RepositoryDirectoryDialogMessage,
	events: RepositoryDirectoryDialogEvents,
}).make({
	init: ($) => {
		const repositoryDirectory = $.props.initialDirectory ?? ''
		return {
			repositoryDirectory,
			debouncedExpectedPaths: derive($.props.workspaceSpec, repositoryDirectory).expectedPaths,
			checks: undefined,
		}
	},
	update: {
		UpdatedDirectory: ($, { value }) => $.evolve({ repositoryDirectory: value }),
		ChangedDebouncedPaths: ($, { paths }) => $.evolve({ debouncedExpectedPaths: paths }),
		ChangedChecks: ($, { checks }) => $.evolve({ checks: () => checks }),
		ClickedCheckAgain: ($) =>
			$.run(RefetchChecks.make({ hostId: $.props.hostId, paths: $.model.debouncedExpectedPaths })),
		ClickedCancel: ($) => $.emit(RepositoryDirectoryDialogEvents.Cancelled()),
		PressedEscape: ($) => $.emit(RepositoryDirectoryDialogEvents.Cancelled()),
		RequestedCloseRepositoryDialog: ($) => $.emit(RepositoryDirectoryDialogEvents.Cancelled()),
		ClickedContinue: ($) => {
			const normalizedDirectory = normalizedDirectoryOf($.model.repositoryDirectory)
			return normalizedDirectory
				? $.emit(RepositoryDirectoryDialogEvents.Continued({ repositoryDirectory: normalizedDirectory }))
				: $.model
		},
		PressedContinueShortcut: ($) => {
			const normalizedDirectory = normalizedDirectoryOf($.model.repositoryDirectory)
			return normalizedDirectory
				? $.emit(RepositoryDirectoryDialogEvents.Continued({ repositoryDirectory: normalizedDirectory }))
				: $.model
		},
	},
	subscriptions: ({ model, props }) => {
		const { expectedPaths, normalizedDirectory } = derive(props.workspaceSpec, model.repositoryDirectory)
		const checksEnabled = props.open && props.isColocated && model.debouncedExpectedPaths.every(Boolean)
		return [
			Subscription.make('debounce-expected-paths', [JSON.stringify(expectedPaths)], ([pathsJson]) =>
				Stream.fromEffect(
					Effect.sleep(DEBOUNCE).pipe(
						Effect.as(
							RepositoryDirectoryDialogMessage.ChangedDebouncedPaths({ paths: pathsOf(pathsJson) }),
						),
					),
				),
			),
			Subscription.make(
				'checks',
				[props.hostId, JSON.stringify(model.debouncedExpectedPaths), checksEnabled],
				([hostId, pathsJson, enabled]) =>
					checksStream(hostId, pathsOf(pathsJson), enabled).pipe(
						Stream.map((checks) => RepositoryDirectoryDialogMessage.ChangedChecks({ checks })),
					),
			),
			props.open &&
				Subscription.make(
					'scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.REPOSITORY_DIRECTORY_DIALOG,
						rootScopeDisabled: true,
						componentName: 'RepositoryDirectoryDialog',
					}),
				),
			props.open &&
				normalizedDirectory !== '' &&
				Subscription.make(
					'continue',
					hotkeyStream('mod+enter', {
						enableOnFormTags: true,
						scopes: SCOPES,
						preventDefault: true,
						stopPropagation: true,
					}).pipe(Stream.map(() => RepositoryDirectoryDialogMessage.PressedContinueShortcut())),
				),
			props.open &&
				Subscription.make(
					'escape',
					hotkeyStream('escape', {
						enableOnFormTags: true,
						scopes: SCOPES,
						preventDefault: true,
						stopPropagation: true,
					}).pipe(Stream.map(() => RepositoryDirectoryDialogMessage.PressedEscape())),
				),
		]
	},
	view: (h, model) => {
		const { open, workspaceSpec, hostId, hostName, isColocated } = h.props
		const { placement, isSingleRepository, normalizedDirectory, expectedPaths } = derive(
			workspaceSpec,
			model.repositoryDirectory,
		)
		const checksMatchCurrentInput =
			model.debouncedExpectedPaths.length === expectedPaths.length &&
			model.debouncedExpectedPaths.every((path, index) => path === expectedPaths[index])
		const query =
			model.checks?.key === checksKeyOf(hostId, model.debouncedExpectedPaths) ? model.checks.query : undefined
		const isChecking =
			isColocated &&
			Boolean(normalizedDirectory) &&
			(!checksMatchCurrentInput || query?.isFetching === true || query?.data === undefined)
		const hasUnavailableRepositories =
			isColocated &&
			checksMatchCurrentInput &&
			!isChecking &&
			expectedPaths.some((path) => query?.data?.find((candidate) => candidate.path === path)?.valid === false)
		const continueDisabled = !normalizedDirectory

		return Dialog(h, {
			props: { open },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press'
						? undefined
						: RepositoryDirectoryDialogMessage.RequestedCloseRepositoryDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'overflow-hidden',
					style: dialogStyle,
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, { class: 'flex items-center gap-2' }).children(
								Icon(h, 'FolderGit2', FolderGit2, { class: 'h-4 w-4' }),
								`Locate this task's ${isSingleRepository ? 'repository' : 'repositories'}`,
							),
							DialogDescription(h, dialog).children(
								`This task has not been set up on ${hostName || 'this host'} yet. ${
									isSingleRepository
										? 'Choose where the existing repository lives so we can create the task folder and start the session.'
										: 'Choose the folder containing the existing repositories so we can create the task folders and start the session.'
								}`,
							),
						),

						h.div.class('space-y-2').children(
							h.label
								.attrs({ for: 'repository-directory' })
								.class('text-xs font-medium uppercase tracking-wider')
								.children(
									isSingleRepository
										? 'Repository or containing folder'
										: 'Folder containing repositories',
								),
							h.p
								.class('text-xs text-muted-foreground')
								.children(
									isSingleRepository
										? 'Choose the existing repository itself or the folder directly containing it.'
										: 'Choose the shared folder containing the complete repository layout below. Do not choose one repository by itself.',
								),
							isColocated
								? DirectorySearchInputWithFilesystem(h, {
										props: {
											id: 'repository-directory',
											value: model.repositoryDirectory,
											placeholder: isSingleRepository
												? '/Users/you/projects/humanlayer'
												: '/Users/you/projects',
											autoFocus: true,
										},
										onEmit: {
											RequestedValue: ({ value }) =>
												RepositoryDirectoryDialogMessage.UpdatedDirectory({ value }),
											Confirmed: () => undefined,
											Validated: () => undefined,
										},
									})
								: Input(h, { class: 'font-mono' })
										.attrs({
											id: 'repository-directory',
											placeholder: isSingleRepository ? '~/projects/humanlayer' : '~/projects',
										})
										.value(model.repositoryDirectory)
										.on('input', ({ value }) =>
											RepositoryDirectoryDialogMessage.UpdatedDirectory({ value }),
										),
							!isColocated &&
								h.p
									.class('text-xs text-muted-foreground')
									.children(
										'This app cannot inspect files on a remote computer. These locations will be checked when the session starts.',
									),
						),

						h.div.class('overflow-x-auto border').children(
							h.table.class('w-full table-fixed text-left text-xs').children(
								h.thead
									.class('border-b bg-muted/40 text-muted-foreground')
									.children(
										h.tr.children(
											h.th.class('w-1/4 px-3 py-2 font-medium').children('Repository'),
											h.th.class('w-1/2 px-3 py-2 font-medium').children('Location on this host'),
											h.th.class('w-1/4 px-3 py-2 font-medium').children('Availability'),
										),
									),
								h.tbody.children(
									placement.repositories.map((repository, index) => {
										const check = query?.data?.find(
											(candidate) => candidate.path === expectedPaths[index],
										)
										return h.tr
											.key(`${repository.localPath}:${index}`)
											.class('border-b last:border-b-0')
											.children(
												h.td
													.class('px-3 py-2')
													.children(
														h.div
															.class('font-medium')
															.children(repositoryName(repository.creatorPath)),
														!isSingleRepository &&
															h.div
																.class('truncate font-mono text-muted-foreground')
																.children(repository.relativePath),
													),
												h.td
													.attrs({ title: expectedPaths[index] })
													.class('truncate px-3 py-2 font-mono')
													.children(
														expectedPaths[index] ||
															h.span
																.class('italic')
																.children('Choose a folder to preview this location'),
													),
												h.td.class('px-3 py-2').children(
													RepositoryAvailability(h, {
														isColocated,
														hasDirectory: Boolean(normalizedDirectory),
														isChecking,
														check,
													}),
												),
											)
									}),
								),
							),
						),
						hasUnavailableRepositories &&
							h.p
								.class('text-xs text-destructive')
								.children(
									'Please choose a different repository folder or clone the necessary repositories into this folder.',
								),

						DialogFooter(h, { class: 'flex items-center justify-between sm:justify-between' }).children(
							h.div.children(
								isColocated &&
									Boolean(normalizedDirectory) &&
									Button(h, { variant: 'ghost', size: 'sm' })
										.on('click', RepositoryDirectoryDialogMessage.ClickedCheckAgain())
										.disabled(isChecking)
										.children(
											Icon(h, 'RefreshCw', RefreshCw, { class: 'mr-1.5 h-3.5 w-3.5' }),
											' Check again',
										),
							),
							h.div.class('flex gap-2').children(
								Button(h, { variant: 'secondary' })
									.on('click', RepositoryDirectoryDialogMessage.ClickedCancel())
									.children(
										'Cancel',
										KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc'),
									),
								Button(h)
									.disabled(continueDisabled)
									.on('click', RepositoryDirectoryDialogMessage.ClickedContinue())
									.children(
										'Use this location',
										KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(confirmShortcut()),
									),
							),
						),
					],
				}) ?? h.text(''),
		})
	},
})
