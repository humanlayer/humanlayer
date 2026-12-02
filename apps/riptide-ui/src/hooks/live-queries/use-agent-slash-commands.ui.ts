import {
	HOST_LEVEL_WORKSPACE_PATH,
	type AgentCommand,
	type AgentCommandScope,
	type AgentSkill,
} from '@humanlayer/db/tables/agent-slash-commands'
import type { CodingAgent } from '@humanlayer/schemas/coding-agent'
import type { SlashCommand } from '@humanlayer/ui/components/rich-text-editor.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { and, eq } from '@tanstack/db'
import { Effect, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

// Keep in sync with `SYSTEM_SLASH_COMMANDS`, which marks the same built-ins.
const START_OF_MESSAGE_ONLY_COMMANDS = new Set(['compact', 'clear'])

export const DISCOVERY_REQUEST_DEBOUNCE_MS = 500

function sourceForScope(scope: AgentCommandScope | undefined): SlashCommand['source'] {
	return scope === 'user' ? 'global' : 'local'
}

export function toSlashCommand(command: AgentCommand): SlashCommand {
	const name = command.name.replace(/^\//, '')
	const slashCommand: SlashCommand = { name: `/${name}`, source: sourceForScope(command.scope) }
	if (command.description) slashCommand.description = command.description
	if (START_OF_MESSAGE_ONLY_COMMANDS.has(name.toLowerCase())) slashCommand.startOfMessageOnly = true
	return slashCommand
}

export function skillToSlashCommand(skill: AgentSkill): SlashCommand {
	const slashCommand: SlashCommand = {
		name: `/${skill.name.replace(/^\//, '')}`,
		source: sourceForScope(skill.scope),
	}
	if (skill.description) slashCommand.description = skill.description
	return slashCommand
}

export function firstByName(...groups: SlashCommand[][]): SlashCommand[] {
	const byName = new Map<string, SlashCommand>()
	for (const group of groups) {
		for (const command of group) {
			const key = command.name.toLowerCase()
			if (!byName.has(key)) byName.set(key, command)
		}
	}
	return [...byName.values()]
}

// `useSettingsStore((state) => state.agentCommandDiscoveryEnabled)` as a Stream.
export const agentCommandDiscoveryEnabledStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (state) => state.agentCommandDiscoveryEnabled)

// The live query of `useAgentSlashCommands`: the rows the host's daemon reported for the agent (schema:
// `opaque<LiveQueryRead<...>>()`). Read as disabled while `discoveryEnabled`, `hostId` or `agent` is missing.
//   Subscription.make('agentSlashCommandRows', [hostId, agent, discoveryEnabled], ([hostId, agent, discoveryEnabled]) =>
//     agentSlashCommandRowsStream({ hostId, agent, discoveryEnabled }).pipe(Stream.map(toMessage)))
export const agentSlashCommandRowsStream = ({
	hostId,
	agent,
	discoveryEnabled,
}: {
	hostId: string | null | undefined
	agent: CodingAgent | null | undefined
	discoveryEnabled: boolean
}) =>
	syncLiveQueryStream((q, { agentSlashCommandsCollection }) => {
		if (!hostId || !agent || !discoveryEnabled) {
			return undefined
		}
		return q
			.from({ rows: agentSlashCommandsCollection })
			.select(({ rows }) => ({
				workspace_path: rows.workspace_path,
				commands: rows.commands,
				skills: rows.skills,
			}))
			.where(({ rows }) => and(eq(rows.host_id, hostId), eq(rows.agent, agent)))
	})

type AgentSlashCommandRows = NonNullable<Stream.Success<ReturnType<typeof agentSlashCommandRowsStream>>['data']>

// The `useMemo` of `useAgentSlashCommands`: the commands to offer, from the rows `agentSlashCommandRowsStream` read.
export const resolveAgentSlashCommands = ({
	rows,
	discoveryEnabled,
	hostId,
	agent,
	workspacePath,
	fallbackCommands,
	omitStartOfMessageOnly = false,
}: {
	rows: AgentSlashCommandRows | undefined
	discoveryEnabled: boolean
	hostId: string | null | undefined
	agent: CodingAgent | null | undefined
	workspacePath: string | null | undefined
	fallbackCommands: SlashCommand[]
	omitStartOfMessageOnly?: boolean
}): SlashCommand[] => {
	if (!discoveryEnabled || !hostId || !agent || !rows || rows.length === 0) {
		return fallbackCommands
	}

	const workspaceRow = workspacePath ? rows.find((row) => row.workspace_path === workspacePath) : undefined
	const hostRow = rows.find((row) => row.workspace_path === HOST_LEVEL_WORKSPACE_PATH)

	const discovered = [workspaceRow, hostRow].filter((row) => row !== undefined)
	if (discovered.length === 0) {
		return fallbackCommands
	}

	// The agent lists skills among its commands too, without scope; the on-disk skill entry wins.
	const merged = firstByName(
		...discovered.map((row) => [...row.skills.map(skillToSlashCommand), ...row.commands.map(toSlashCommand)]),
		fallbackCommands,
	)
	return omitStartOfMessageOnly ? merged.filter((command) => !command.startOfMessageOnly) : merged
}

// `useDebounce(workspacePath?.trim() ?? '', 500)`: a Command body that reports the path once it has stood still for
// the debounce window. The Model starts from the trimmed path (the hook's first value was not delayed) and takes
// the report only while it still equals the current path.
export const settleWorkspacePath = (workspacePath: string | null | undefined) =>
	Effect.sleep(DISCOVERY_REQUEST_DEBOUNCE_MS).pipe(Effect.as(workspacePath?.trim() ?? ''))

// `useDiscoverWorkspaceAgentCommands`: sessions report their own working directory, which for a worktree is never the
// repo the composer selects, so ask the daemon for the selected directory directly. It emits nothing: the answer reaches
// the rows through sync. `settledWorkspacePath` is the debounced path; `alreadyReported` is whether the rows already
// list it; `enabled` is `discoveryEnabled && rows.isReady`.
//   Subscription.make('discoverWorkspaceAgentCommands', [hostId, agent, settledWorkspacePath, enabled, alreadyReported], (...) =>
//     discoverWorkspaceAgentCommandsStream({ ... }))
export const discoverWorkspaceAgentCommandsStream = ({
	hostId,
	agent,
	settledWorkspacePath,
	enabled,
	alreadyReported,
}: {
	hostId: string | null | undefined
	agent: CodingAgent | null | undefined
	settledWorkspacePath: string
	enabled: boolean
	alreadyReported: boolean
}): Stream.Stream<never> =>
	apiQueryStream(({ queryClient: api }) => ({
		...api.agentCommands.discoverWorkspace.queryOptions({
			input: { hostId: hostId ?? '', agent: 'claude', workspacePath: settledWorkspacePath },
			context: { silent: true },
		}),
		enabled: enabled && !!hostId && agent === 'claude' && settledWorkspacePath.length > 0 && !alreadyReported,
		refetchOnWindowFocus: false,
		retry: false,
	})).pipe(Stream.drain)
