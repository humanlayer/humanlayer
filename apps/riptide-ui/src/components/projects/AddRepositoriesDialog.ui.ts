import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import type { DiscoveredGitRepository } from '@humanlayer/riptide-electron-rpc'
import { normalizeRepositoryIdentity } from '@humanlayer/schemas/effect/project-workspace'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Plus } from 'lucide'
import { toast } from 'sonner'

import { DirectorySearchInputWithFilesystem } from '@/components/DirectorySearchInputWithFilesystem.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { getHostId as getDesktopHostId } from '@/integrations/desktop/host'
import { isDesktop } from '@/lib/utils'

import { ProjectRepositoryEditorProps } from './ProjectRepositoryEditor.ui'
import { repositoryRecipe, type RepositoryDraft } from './RepositorySetupForm'
import { RepositorySetupForm } from './RepositorySetupForm.ui'
import {
	debouncedDirectoryStream,
	type RepositoryDiscoveryQuery,
	repositoryDiscoveryQueryStream,
	repositoryDiscoveryState,
} from './useRepositoryDiscovery.ui'

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]

const RepositoryDraftSchema = ProjectRepositoryEditorProps.fields.repository

export const AddRepositoriesDialogProps = Schema.Struct({
	project: opaque<Project>(),
	// Awaited after the repository is saved, to refresh the project list.
	onChanged: opaque<() => Promise<void>>(),
})

export const AddRepositoriesDialogEvents = UiSchema.TaggedEnum({
	// `onClose()`: the dialog was dismissed, or a repository was added.
	Closed: {},
})

const AddRepositoriesDialogMessage = UiSchema.TaggedEnum({
	UpdatedDirectory: { value: Schema.String },
	DebouncedDirectory: { directory: Schema.String },
	ChangedDiscovery: { query: opaque<RepositoryDiscoveryQuery | undefined>() },
	ChangedAuth: { userId: Schema.NullOr(Schema.String) },
	PickedRemote: { path: Schema.String, url: Schema.String },
	ClickedSelectRepository: { draft: RepositoryDraftSchema },
	ClickedBack: {},
	ChangedFormBusy: { busy: Schema.Boolean },
	RequestedClose: {},
	AddedRepository: {},
})

// The save runs inside the form's Command and closes the dialog when it is done: a Subscription hears it here.
const addedListeners = new Set<(projectId: string) => void>()

const addedStream = (projectId: string): Stream.Stream<string> =>
	Stream.callback<string>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const listener = (added: string) => {
					if (added === projectId) {
						Queue.offerUnsafe(queue, added)
					}
				}
				addedListeners.add(listener)
				return listener
			}),
			(listener) =>
				Effect.sync(() => {
					addedListeners.delete(listener)
				}),
		),
	)

const addRepository = async (input: {
	readonly project: Project
	readonly canEdit: boolean
	readonly draft: RepositoryDraft
	readonly onChanged: () => Promise<void>
}) => {
	const { project, canEdit, draft, onChanged } = input
	const api = readApi().queryClient
	if (!isDesktop()) {
		throw new Error('Adding repositories requires the desktop app')
	}
	if (!canEdit) {
		throw new Error('Only the owner can edit this project')
	}
	if (!draft.path) {
		throw new Error('Select a local repository folder')
	}
	const existingIdentities = new Set(project.repositories.map((repository) => repository.repositoryIdentity))
	const repositoryIdentity = normalizeRepositoryIdentity(draft.remoteUrl)
	if (!repositoryIdentity || existingIdentities.has(repositoryIdentity)) {
		throw new Error('Unsupported or duplicate repository')
	}
	const hostId = await getDesktopHostId()
	if (!hostId) {
		throw new Error('Adding repositories requires the local desktop host')
	}
	const repositories = [
		...project.repositories.map((entry) => (draft.default ? { ...entry, default: false } : entry)),
		{ ...repositoryRecipe(draft), repositoryIdentity },
	]
	await Effect.runPromise(mutate(api.projects.v2.update.mutationOptions(), { projectId: project.id, repositories }))
	try {
		const { location } = await readQueryClient().fetchQuery(
			api.projects.v2.get.queryOptions({ input: { projectId: project.id, hostId } }),
		)
		const identities = new Set(repositories.map((entry) => entry.repositoryIdentity))
		const retainedPaths = Object.fromEntries(
			Object.entries(location?.repositoryPaths ?? {}).filter(([identity]) => identities.has(identity)),
		)
		await Effect.runPromise(
			mutate(api.projects.v2.locations.upsert.mutationOptions(), {
				projectId: project.id,
				hostId,
				repositoryPaths: { ...retainedPaths, [repositoryIdentity]: draft.path },
			}),
		)
	} catch {
		toast.warning('Repository added, but its local path could not be saved for this host')
	}
	// The recipe is already saved. A refresh failure must not offer a duplicate add.
	try {
		await onChanged()
	} catch {
		toast.warning('Repository added, but the project list could not refresh')
	}
	toast.success('Repository added')
	addedListeners.forEach((listener) => listener(project.id))
}

// What the directory field searches: the typed path on the desktop, nothing elsewhere.
const searchedDirectory = (directory: string) => (isDesktop() ? directory : '')

const AddRepositoriesDialogDef = Html.component({
	name: 'AddRepositoriesDialog',
	props: AddRepositoriesDialogProps,
	model: Schema.Struct({
		directory: Schema.String,
		debouncedDirectory: Schema.String,
		query: opaque<RepositoryDiscoveryQuery | undefined>(),
		remoteByPath: Schema.Record(Schema.String, Schema.String),
		busy: Schema.Boolean,
		selected: Schema.NullOr(RepositoryDraftSchema),
		userId: Schema.NullOr(Schema.String),
	}),
	message: AddRepositoriesDialogMessage,
	events: AddRepositoriesDialogEvents,
})

// `handleClose`: nothing closes the dialog while a repository is being saved.
const requestClose = AddRepositoriesDialogDef.update(($) =>
	$.model.busy ? $.model : $.emit(AddRepositoriesDialogEvents.Closed()),
)

export const AddRepositoriesDialog = AddRepositoriesDialogDef.make({
	init: () => ({
		directory: '',
		debouncedDirectory: '',
		query: undefined,
		remoteByPath: {},
		busy: false,
		selected: null,
		userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
	}),
	update: {
		UpdatedDirectory: ($, { value }) => $.evolve({ directory: value }),
		DebouncedDirectory: ($, { directory }) => $.evolve({ debouncedDirectory: directory }),
		ChangedDiscovery: ($, { query }) => $.evolve({ query }),
		ChangedAuth: ($, { userId }) => $.evolve({ userId }),
		PickedRemote: ($, { path, url }) => $.evolve({ remoteByPath: (current) => ({ ...current, [path]: url }) }),
		ClickedSelectRepository: ($, { draft }) => $.evolve({ selected: draft }),
		ClickedBack: ($) => $.evolve({ selected: null }),
		ChangedFormBusy: ($, { busy }) => $.evolve({ busy }),
		RequestedClose: requestClose,
		AddedRepository: ($) => $.emit(AddRepositoriesDialogEvents.Closed()),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'scope',
			hotkeyScopeStream({
				scope: HOTKEY_SCOPES.PROJECT_ADD_REPOSITORIES_DIALOG,
				rootScopeDisabled: true,
				componentName: 'AddRepositoriesDialog',
			}),
		),
		Subscription.make(
			'hotkey:escape',
			hotkeyStream('escape', {
				enableOnFormTags: true,
				enableOnContentEditable: true,
				scopes: [HOTKEY_SCOPES.PROJECT_ADD_REPOSITORIES_DIALOG],
				preventDefault: true,
				stopPropagation: true,
			}).pipe(Stream.map(() => AddRepositoriesDialogMessage.RequestedClose())),
		),
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => AddRepositoriesDialogMessage.ChangedAuth({ userId })),
			),
		),
		Subscription.make('added', [props.project.id], ([projectId]) =>
			addedStream(projectId).pipe(Stream.map(() => AddRepositoriesDialogMessage.AddedRepository())),
		),
		Subscription.make('discovery-debounce', [searchedDirectory(model.directory)], ([directory]) =>
			debouncedDirectoryStream(directory).pipe(
				Stream.map((debounced) => AddRepositoriesDialogMessage.DebouncedDirectory({ directory: debounced })),
			),
		),
		Subscription.make('discovery', [model.debouncedDirectory.trim()], ([trimmed]) =>
			repositoryDiscoveryQueryStream(trimmed).pipe(
				Stream.map((query) => AddRepositoriesDialogMessage.ChangedDiscovery({ query })),
			),
		),
	],
	view: (h, model) => {
		const { project, onChanged } = h.props
		const { directory, debouncedDirectory, query, remoteByPath, busy, selected, userId } = model
		const desktop = isDesktop()
		const canEdit = userId === project.resourceOwnerUserId
		const { result, isChecking } = repositoryDiscoveryState({
			directory: searchedDirectory(directory),
			debouncedDirectory,
			query,
		})
		const discovered: ReadonlyArray<DiscoveredGitRepository> = result?.status === 'ok' ? result.repositories : []
		const existingIdentities = new Set(project.repositories.map((repository) => repository.repositoryIdentity))
		const selectedRemoteUrl = (repository: DiscoveredGitRepository) =>
			remoteByPath[repository.path] ??
			repository.remotes.find((remote) => remote.name === 'origin')?.url ??
			repository.remotes[0]?.url ??
			''
		const selectedRemoteName = (repository: DiscoveredGitRepository) =>
			repository.remotes.find((remote) => remote.url === selectedRemoteUrl(repository))?.name ??
			repository.remotes[0]?.name ??
			''

		const repositoryRow = (repository: DiscoveredGitRepository) => {
			const identity = normalizeRepositoryIdentity(selectedRemoteUrl(repository))
			const alreadyAdded = identity !== undefined && existingIdentities.has(identity)
			const details = [
				h.div.class('truncate text-sm font-medium').children(repository.name),
				h.div.class('truncate text-xs text-muted-foreground').children(repository.path),
				identity === undefined
					? h.p
							.class('text-xs text-muted-foreground')
							.children(
								repository.remotes.length === 0
									? 'No Git remote configured. Add a remote before adding this repository.'
									: 'Choose a supported Git remote before adding this repository.',
							)
					: undefined,
			]
			const info =
				repository.remotes.length > 1
					? Select(h, {
							key: repository.path,
							props: {
								items: repository.remotes.map((remote) => ({
									value: remote.name,
									label: `${remote.name}: ${remote.url}`,
								})),
								value: selectedRemoteName(repository),
							},
							onEmit: {
								RequestedOpen: () => undefined,
								RequestedClose: () => undefined,
								Picked: ({ value }) => {
									const remote = repository.remotes.find((entry) => entry.name === value)
									return remote === undefined
										? undefined
										: AddRepositoriesDialogMessage.PickedRemote({
												path: repository.path,
												url: remote.url,
											})
								},
							},
							view: (select) =>
								h.div.class('min-w-0 flex-1').children(
									...details,
									SelectContent(h, select, {
										class: 'rounded-none',
										children: repository.remotes.map((remote) =>
											SelectItem(h, select, {
												value: remote.name,
												class: 'rounded-none',
												children: [`${remote.name}: ${remote.url}`],
											}),
										),
									}),
									SelectTrigger(h, select, {
										size: 'sm',
										class: 'mt-1 w-full rounded-none',
										children: [SelectValue(h, select)],
									}).attr('aria-label', `Remote for ${repository.name}`),
								),
						})
					: h.div.class('min-w-0 flex-1').children(...details)
			return h.div
				.key(repository.path)
				.class('flex items-center justify-between gap-3 py-2.5')
				.children(
					info,
					h.div.class('flex shrink-0 items-center gap-3').children(
						h.span.class('text-xs text-muted-foreground').children(repository.defaultBranch),
						alreadyAdded
							? h.span.class('text-xs text-muted-foreground').children('added')
							: Button(h, { size: 'xs', variant: 'outline' })
									.attr('aria-label', `Select ${repository.name}`)
									.disabled(!canEdit || identity === undefined)
									.on('click', () =>
										AddRepositoriesDialogMessage.ClickedSelectRepository({
											draft: {
												path: repository.path,
												remoteUrl: selectedRemoteUrl(repository),
												remotes: [...repository.remotes],
												defaultBranch: repository.defaultBranch,
												default: project.repositories.length === 0,
												autoPushBranch: false,
												copyGlobsText: '',
												setupCommand: '',
											},
										}),
									)
									.children(Icon(h, 'Plus', Plus, { class: 'size-3.5' }), 'Select'),
					),
				)
		}

		const browse = () => [
			h.div.class('min-h-0 overflow-y-auto space-y-3 p-6').children(
				DirectorySearchInputWithFilesystem(h, {
					props: {
						ariaLabel: 'Repository or containing directory',
						value: directory,
						placeholder: '/path/to/repository-or-parent',
					},
					onEmit: {
						RequestedValue: ({ value }) => AddRepositoriesDialogMessage.UpdatedDirectory({ value }),
						Confirmed: () => undefined,
						Validated: () => undefined,
					},
				}),
				isChecking
					? h.p.class('text-xs text-muted-foreground').children('Searching for repositories…')
					: undefined,
				result?.status === 'invalid'
					? h.p.class('text-xs text-destructive').children(result.message)
					: undefined,
				result?.status === 'ok' && discovered.length === 0
					? h.p
							.class('text-xs text-muted-foreground')
							.children('No Git repositories found in this directory.')
					: undefined,
				// Keep long repository paths from widening the dialog.
				discovered.length > 0
					? h.div.class('max-h-80 min-w-0 divide-y overflow-y-auto').children(discovered.map(repositoryRow))
					: undefined,
			),
			DialogFooter(h, { class: 'shrink-0 border-t p-6' }).children(
				Button(h, { variant: 'secondary' })
					.on('click', () => AddRepositoriesDialogMessage.RequestedClose())
					.children('Done', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
			),
		]

		const body = () => {
			if (!desktop) {
				return [
					DialogFooter(h, { class: 'p-6' }).children(
						Button(h)
							.on('click', () => AddRepositoriesDialogMessage.RequestedClose())
							.children('Done'),
					),
				]
			}
			if (selected !== null) {
				return [
					RepositorySetupForm(h, {
						props: {
							initial: selected,
							adding: true,
							disabled: !canEdit,
							hotkeyScope: HOTKEY_SCOPES.PROJECT_ADD_REPOSITORIES_DIALOG,
							hasBack: true,
							onSave: (draft) => addRepository({ project, canEdit, draft, onChanged }),
						},
						onEmit: {
							ChangedBusy: ({ busy: next }) =>
								AddRepositoriesDialogMessage.ChangedFormBusy({ busy: next }),
							RequestedCancel: () => AddRepositoriesDialogMessage.RequestedClose(),
							RequestedBack: () => AddRepositoriesDialogMessage.ClickedBack(),
						},
					}),
				]
			}
			return browse()
		}

		return Dialog(h, {
			props: { open: true },
			onEmit: {
				// Radix's onEscapeKeyDown and onPointerDownOutside were prevented: only the close button closes the dialog.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press'
						? undefined
						: AddRepositoriesDialogMessage.RequestedClose(),
				RequestedOpen: () => undefined,
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl',
					showCloseButton: !busy,
					children: [
						DialogHeader(h, { class: 'shrink-0 border-b p-6 pr-12' }).children(
							DialogTitle(h, dialog).children(selected ? 'Configure repository' : 'Add repositories'),
							DialogDescription(h, dialog).children(
								desktop
									? 'Type a repository path or a directory that contains repositories. Discovery runs as you type. Review setup before adding.'
									: 'Adding repositories currently requires the desktop app. GitHub repository selection is available when creating a project, but is not yet supported here.',
							),
						),
						...body(),
					],
				}) ?? h.text(''),
		})
	},
})
