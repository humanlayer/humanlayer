import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { QueriesObserver, type QueryObserverResult } from '@tanstack/query-core'
import { Effect, Stream } from 'effect'

import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { ApiBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { parseGitHubIssueInput } from '@/lib/github-issue-input'
import { integrationNotSetUpMessage } from '@/lib/integration-capabilities'

export const LAST_GITHUB_REPOSITORY_KEY = 'riptide:lastUsedGitHubRepository'

// `useGitHubIssuePreviewSource(input)` as streams, a few Effects and pure functions over what they read. The component
// that used the hook keeps these in its Model:
//
//   githubConfigured    `githubConfiguredStream()` (initial `useSettingsStore.getState().githubConfigured`)
//   connections         `githubConnectionsStream(enabled)`
//   repositoryResults   `githubRepositoriesStream(connectionIds, enabled)`
//   preview             `githubIssuePreviewStream(githubIssuePreviewRequest(...))`
//   debouncedIssueInput `debouncedIssueInputStream(issueInput)`
//   remembered          `rememberedRepositoryKeyStream()` (`useLocalStorage`'s value)
//   selectedKey         set by `selectRepository`'s first half: `repositoryKeyOf(repository)`
//
// Every `enabled` the streams take is the caller's `enabled && githubConfigured`: without GitHub keys on this deployment
// nothing can answer, so no query runs. The component
// then derives the hook's result with `usableGitHubConnections`, `githubRepositoryOptions`, `selectedGitHubRepository`
// and `githubIssuePreviewSummary`, in that order. `selectRepository` is `rememberRepositoryKey(key)` as a Command plus
// the Model write; `changeIssueInput` is `changeGitHubIssueInput`, whose answer says what to select and what to store.

type RiptideApi = ReturnType<typeof readApi>
type GitHubApi = RiptideApi['client']['integrations']['github']
type ConnectionsData = Awaited<ReturnType<GitHubApi['listConnections']>>
type RepositoriesData = Awaited<ReturnType<GitHubApi['listRepositories']>>
type GitHubConnection = ConnectionsData['connections'][number]

export type GitHubConnectionsResult = QueryObserverResult<ConnectionsData>
export type GitHubRepositoriesResult = QueryObserverResult<RepositoriesData>

// The hook's `useSettingsStore((state) => state.githubConfigured)`: whether this deployment has GitHub keys at all.
export const githubConfiguredStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (state) => state.githubConfigured)

// The hook's `connectionsQuery`, as a Stream of its result (schema: `opaque<GitHubConnectionsResult>()`).
export const githubConnectionsStream = (enabled: boolean) =>
	apiQueryStream((api) => ({
		...api.queryClient.integrations.github.listConnections.queryOptions({ input: {}, context: { silent: true } }),
		enabled,
	}))

// The hook's `useQueries` over the usable connections, as a Stream of their results in order. Key the Subscription on
// `connectionIds`, the usable connections' ids joined with `,`, and `enabled`.
export const githubConnectionIds = (connections: ReadonlyArray<GitHubConnection>): string =>
	connections.map((connection) => connection.id).join(',')

export const githubRepositoriesStream = (
	connectionIds: string,
	enabled: boolean,
): Stream.Stream<ReadonlyArray<GitHubRepositoriesResult>> =>
	bridgeStream(ApiBridge).pipe(
		Stream.switchMap((api) =>
			Stream.suspend(() => {
				const ids = connectionIds === '' ? [] : connectionIds.split(',')
				const observer = new QueriesObserver(
					readQueryClient(),
					ids.map((connectionId) => ({
						...api.queryClient.integrations.github.listRepositories.queryOptions({
							input: { connectionId },
							context: { silent: true },
						}),
						enabled,
					})),
				)
				return storeStream({
					subscribe: (changed) => observer.subscribe(() => changed()),
					// SAFETY: each observer was built from `listRepositories.queryOptions`, so its data is `RepositoriesData`.
					read: () => observer.getCurrentResult() as ReadonlyArray<GitHubRepositoriesResult>,
				})
			}),
		),
	)

// `useDebounce(issueInput, 300)`: the value now, then each value once it has held still for 300ms. Key the Subscription
// on `issueInput`; the Model field starts at the initial `issueInput`, as the hook's state did.
export const debouncedIssueInputStream = (issueInput: string): Stream.Stream<string> =>
	Stream.fromEffect(Effect.sleep('300 millis').pipe(Effect.as(issueInput)))

// `useLocalStorage(LAST_GITHUB_REPOSITORY_KEY, null)`: the stored key, and a window `storage` event tells every reader.
const readRememberedRepositoryKey = (): string | null => {
	const raw = window.localStorage.getItem(LAST_GITHUB_REPOSITORY_KEY)
	const parsed: unknown = raw ? JSON.parse(raw) : null
	return typeof parsed === 'string' ? parsed : null
}

const writeRememberedRepositoryKey = (value: string | null) => {
	if (value === null) {
		window.localStorage.removeItem(LAST_GITHUB_REPOSITORY_KEY)
		window.dispatchEvent(new StorageEvent('storage', { key: LAST_GITHUB_REPOSITORY_KEY, newValue: null }))
		return
	}
	const stringified = JSON.stringify(value)
	window.localStorage.setItem(LAST_GITHUB_REPOSITORY_KEY, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key: LAST_GITHUB_REPOSITORY_KEY, newValue: stringified }))
}

export const rememberedRepositoryKeyStream = (): Stream.Stream<string | null> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: readRememberedRepositoryKey,
	}).pipe(Stream.changes)

// What `useLocalStorage` did on mount: write the default for a key nothing stored yet. A Command body, issued from `init`.
export const ensureRememberedRepositoryKey = Effect.sync(() => {
	if (window.localStorage.getItem(LAST_GITHUB_REPOSITORY_KEY) === null) {
		window.localStorage.setItem(LAST_GITHUB_REPOSITORY_KEY, JSON.stringify(null))
		window.dispatchEvent(
			new StorageEvent('storage', { key: LAST_GITHUB_REPOSITORY_KEY, newValue: JSON.stringify(null) }),
		)
	}
})

// `setRememberedRepositoryKey(key)`: a Command body.
export const rememberRepositoryKey = (repositoryKey: string) =>
	Effect.sync(() => {
		writeRememberedRepositoryKey(repositoryKey)
	})

export const repositoryKeyOf = (repository: GitHubRepositoryOption): string =>
	`${repository.connectionId}:${repository.repositoryId}`

export const usableGitHubConnections = (
	connections: Pick<GitHubConnectionsResult, 'data'>,
): ReadonlyArray<GitHubConnection> =>
	connections.data?.connections.filter(
		(connection) =>
			connection.status === 'active' && !connection.needsReauth && connection.capabilities.previewIssue,
	) ?? []

// The hook's `repositories` and `selectableRepositories`, from the usable connections and their query results.
export const githubRepositoryOptions = (
	usableConnections: ReadonlyArray<GitHubConnection>,
	repositoryResults: ReadonlyArray<GitHubRepositoriesResult>,
) => {
	const repositories: ReadonlyArray<GitHubRepositoryOption> = usableConnections.flatMap((connection, index) =>
		(repositoryResults[index]?.data?.repositories ?? []).map((repository) => ({
			connectionId: connection.id,
			repositoryId: repository.id,
			fullName: repository.fullName,
			accountLogin: connection.accountLogin,
			private: repository.private,
			archived: repository.archived,
		})),
	)
	return { repositories, selectableRepositories: repositories.filter((repository) => !repository.archived) }
}

export const selectedGitHubRepository = (input: {
	readonly selectableRepositories: ReadonlyArray<GitHubRepositoryOption>
	readonly selectedRepositoryKey: string | null
	readonly rememberedRepositoryKey: string | null
	readonly initialRepositoryId?: string | null
	readonly initialConnectionId?: string | null
	/** An `owner/name` to start on when nothing else is chosen, such as the project's repository. */
	readonly preferredRepositoryFullName?: string | null
}): GitHubRepositoryOption | null =>
	input.selectableRepositories.find((repository) => repositoryKeyOf(repository) === input.selectedRepositoryKey) ??
	input.selectableRepositories.find(
		(repository) =>
			repository.connectionId === input.initialConnectionId &&
			repository.repositoryId === input.initialRepositoryId,
	) ??
	input.selectableRepositories.find(
		(repository) => repository.fullName.toLowerCase() === input.preferredRepositoryFullName?.toLowerCase(),
	) ??
	input.selectableRepositories.find((repository) => repositoryKeyOf(repository) === input.rememberedRepositoryKey) ??
	input.selectableRepositories[0] ??
	null

// The hook's `changeIssueInput(value)`: a pasted issue URL of an installed repository selects that repository and keeps
// only the issue number; anything else is stored as typed. `repository` is what to select, `issueInput` what to store.
export const changeGitHubIssueInput = (
	value: string,
	selectableRepositories: ReadonlyArray<GitHubRepositoryOption>,
): { readonly repository: GitHubRepositoryOption | null; readonly issueInput: string } => {
	const parsedValue = parseGitHubIssueInput(value)
	if (parsedValue.ok && parsedValue.repositoryFullName) {
		const matchingRepository = selectableRepositories.find(
			(repository) => repository.fullName.toLowerCase() === parsedValue.repositoryFullName?.toLowerCase(),
		)
		if (matchingRepository) {
			return { repository: matchingRepository, issueInput: String(parsedValue.issueNumber) }
		}
	}
	return { repository: null, issueInput: value }
}

// What the preview query is asked: the args of `githubIssuePreviewStream`, and whether it runs. Key its Subscription on
// these four primitives.
export const githubIssuePreviewRequest = (input: {
	readonly enabled: boolean
	readonly selectedRepository: GitHubRepositoryOption | null
	readonly debouncedIssueInput: string
}) => {
	const debouncedParsedInput = input.debouncedIssueInput.trim()
		? parseGitHubIssueInput(input.debouncedIssueInput)
		: null
	return {
		enabled:
			input.enabled &&
			input.selectedRepository !== null &&
			debouncedParsedInput?.ok === true &&
			(debouncedParsedInput.repositoryFullName === null ||
				debouncedParsedInput.repositoryFullName.toLowerCase() ===
					input.selectedRepository.fullName.toLowerCase()),
		connectionId: input.selectedRepository?.connectionId ?? null,
		repositoryId: input.selectedRepository?.repositoryId ?? null,
		issueInput: input.debouncedIssueInput,
	}
}

export const githubIssuePreviewStream = (request: ReturnType<typeof githubIssuePreviewRequest>) =>
	apiQueryStream((api) => ({
		...api.queryClient.integrations.github.getIssuePreview.queryOptions({
			input: {
				connectionId: request.connectionId ?? '00000000-0000-0000-0000-000000000000',
				repositoryId: request.repositoryId ?? '0',
				issueInput: request.issueInput,
			},
			context: { silent: true },
		}),
		enabled: request.enabled,
	}))

export type GitHubIssuePreviewResult = Stream.Success<ReturnType<typeof githubIssuePreviewStream>>

function previewErrorMessage(error: unknown): string | null {
	if (!error || typeof error !== 'object') return error ? 'Unable to preview this GitHub issue.' : null
	const topLevelMessage = 'message' in error ? error.message : undefined
	const data = 'data' in error ? error.data : undefined
	const dataMessage = data && typeof data === 'object' && 'message' in data ? data.message : undefined
	const code = typeof dataMessage === 'string' ? dataMessage : topLevelMessage
	switch (code) {
		case 'repository_mismatch':
			return 'The issue URL does not match the selected repository.'
		case 'github_installation_suspended':
			return 'This GitHub installation is suspended. Ask an administrator to restore it in GitHub.'
		case 'github_issues_permission_required':
			return 'This installation needs Issues: read permission before it can preview issues.'
		case 'github_integration_disabled':
			return 'GitHub issue import is disabled for this organization.'
		default:
			return typeof code === 'string' && code !== 'NOT_FOUND'
				? code
				: 'Issue not found or no longer accessible from this installation.'
	}
}

function githubDisabledReason({
	hasConnections,
	hasSuspendedConnections,
	hasPermissionBlockedConnections,
	hasUsableConnections,
	enabled,
	hasSelectableRepositories,
}: {
	hasConnections: boolean
	hasSuspendedConnections: boolean
	hasPermissionBlockedConnections: boolean
	hasUsableConnections: boolean
	enabled: boolean | undefined
	hasSelectableRepositories: boolean
}): string | null {
	if (!hasConnections) return 'Connect GitHub in organization settings to import an issue.'
	if (hasSuspendedConnections && !hasUsableConnections) return 'The installed GitHub connection is suspended.'
	if (hasPermissionBlockedConnections && !hasUsableConnections) {
		return 'The installed GitHub connection needs Issues: read permission.'
	}
	if (enabled === false) return 'GitHub issue import is disabled for this organization.'
	if (!hasSelectableRepositories) return 'No usable repositories are installed.'
	return null
}

// The rest of the hook's result: what the form shows, from the raw results and the input as the user typed it.
export const githubIssuePreviewSummary = (input: {
	readonly issueInput: string
	/** The settings store's `githubConfigured`. */
	readonly isConfigured: boolean
	// What the hook read before a query had answered is these fields alone: a component may stand in for a result it has not got yet.
	readonly connections: Pick<GitHubConnectionsResult, 'data' | 'isLoading'>
	readonly repositoryResults: ReadonlyArray<Pick<GitHubRepositoriesResult, 'isLoading'>>
	readonly preview: Pick<GitHubIssuePreviewResult, 'data' | 'isFetching' | 'error'>
	readonly usableConnections: ReadonlyArray<GitHubConnection>
	readonly selectableRepositories: ReadonlyArray<GitHubRepositoryOption>
}) => {
	const parsedInput = input.issueInput.trim() ? parseGitHubIssueInput(input.issueInput) : null
	const inputRepositoryIsInstalled =
		parsedInput?.ok === true && parsedInput.repositoryFullName !== null
			? input.selectableRepositories.some(
					(repository) => repository.fullName.toLowerCase() === parsedInput.repositoryFullName?.toLowerCase(),
				)
			: true
	const localInputError =
		parsedInput && !parsedInput.ok
			? parsedInput.message
			: !inputRepositoryIsInstalled
				? 'The repository in this URL is not installed for your organization.'
				: null

	const hasConnections = (input.connections.data?.connections.length ?? 0) > 0
	const hasSuspendedConnections = input.connections.data?.connections.some(
		(connection) => connection.status === 'suspended',
	)
	const hasPermissionBlockedConnections = input.connections.data?.connections.some(
		(connection) => !connection.capabilities.previewIssue,
	)
	const disabledReason = !input.isConfigured
		? integrationNotSetUpMessage('GitHub')
		: githubDisabledReason({
				hasConnections,
				hasSuspendedConnections: hasSuspendedConnections === true,
				hasPermissionBlockedConnections: hasPermissionBlockedConnections === true,
				hasUsableConnections: input.usableConnections.length > 0,
				enabled: input.connections.data?.enabled,
				hasSelectableRepositories: input.selectableRepositories.length > 0,
			})

	return {
		preview: input.preview.data ?? null,
		isLoadingRepositories: input.connections.isLoading || input.repositoryResults.some((query) => query.isLoading),
		isFetchingPreview: input.preview.isFetching,
		inputError: localInputError ?? previewErrorMessage(input.preview.error),
		isEnabled:
			input.isConfigured && input.connections.data?.enabled === true && input.selectableRepositories.length > 0,
		/** False when this deployment has no GitHub app: show `disabledReason` with no connect action. */
		isConfigured: input.isConfigured,
		disabledReason,
	}
}
