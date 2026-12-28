import { posix } from 'node:path'

import { sessions } from '@humanlayer/db/tables/sessions'
import { tasks } from '@humanlayer/db/tables/tasks'
import { workspaceRepositoryStatusForUserForHost } from '@humanlayer/db/tables/workspace-repository-status-for-user-for-host'
import { workspaces } from '@humanlayer/db/tables/workspaces'
import { SESSION_RUN_OCCUPIED_STATUSES } from '@humanlayer/riptide-api-contract/daemon/sessions/update'
import { decodeDelivery, DELIVERY_DIAGNOSIS_LABEL } from '@humanlayer/schemas/zod/automatic-delivery'
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'

type Tx = Parameters<Parameters<PostgresJsDatabase['transaction']>[0]>[0]

type SessionRunWait =
	| 'worker-limit'
	| 'writer-limit'
	| 'task-conflict'
	| 'checkout-conflict'
	| 'dependency-conflict'
	| 'unknown-scope'

export interface RunScope {
	taskId: string | null
	workspaceId: string | null
	worktree: string | null
	deliverables: readonly string[]
	name: string | null
	repositories: readonly { repositoryIdentity: string; branch: string; defaultBranch: string }[]
	writer: boolean
}

function ticketKey(value: string) {
	const key = value.trim().toLowerCase()
	if (!/^https?:\/\//.test(key)) return key
	return key
		.replace(/[?#].*$/, '')
		.replace(/\/+$/, '')
		.replace(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/(?:issues|pull)\/(\d+)(?:\/.*)?$/, '$1#$2')
}

export function sessionRunWait(
	candidate: RunScope,
	active: readonly RunScope[],
	capacity: number,
	writerCapacity = 2, // Legacy daemons have no memory pressure signal.
): SessionRunWait | null {
	if (active.length >= capacity) return 'worker-limit'
	if (candidate.writer && active.filter((run) => run.writer).length >= writerCapacity) return 'writer-limit'
	for (const other of active) {
		if (candidate.taskId && candidate.taskId === other.taskId) return 'task-conflict'
		if (candidate.deliverables.some((key) => other.deliverables.includes(key))) return 'dependency-conflict'
		if (candidate.workspaceId && candidate.workspaceId === other.workspaceId) return 'checkout-conflict'
		if (!candidate.worktree || !other.worktree) return 'unknown-scope'
		if (
			candidate.worktree === other.worktree ||
			candidate.worktree.startsWith(`${other.worktree}/`) ||
			other.worktree.startsWith(`${candidate.worktree}/`)
		)
			return 'checkout-conflict'
		if (!candidate.repositories.length || !other.repositories.length) return 'unknown-scope'
		for (const repo of candidate.repositories) {
			for (const peer of other.repositories) {
				if (repo.repositoryIdentity.toLowerCase() !== peer.repositoryIdentity.toLowerCase()) continue
				if (repo.branch === peer.branch) return 'checkout-conflict'
				if (candidate.name && candidate.name === other.name) return 'task-conflict'
				if (repo.branch === peer.defaultBranch || peer.branch === repo.defaultBranch)
					return 'dependency-conflict'
			}
		}
	}
	return null
}

export async function lockSessionRunHost(tx: Tx, hostId: string) {
	// Lock before reading active sessions, not after. The launching row is the durable claim.
	await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'session-run:' + hostId}, 0::bigint))`)
}

export async function checkSessionRunAdmission(
	tx: Tx,
	input: {
		sessionId: string
		hostId: string
		capacity: number
		writerCapacity?: number
		worktrees: readonly { sessionId: string; path: string; branch: string; homeDirectory?: string }[]
	},
) {
	const placement = workspaceRepositoryStatusForUserForHost
	const scope = () =>
		tx
			.select({
				id: sessions.id,
				taskId: sessions.task_id,
				worktree: sessions.working_directory,
				labels: sessions.labels,
				agent: sessions.coding_agent,
				workspaceId: tasks.workspace_id,
				delivery: tasks.automatic_delivery,
				draft: tasks.is_draft,
				archived: tasks.archived,
				externalId: tasks.external_task_id,
				ticketUrl: tasks.ticket_url,
				ticketId: tasks.ticket_id,
				ticketRepository: tasks.ticket_repository_full_name,
				name: tasks.name,
				organizationId: sessions.organization_id,
				repositories: workspaces.repositories,
				materialized: sql<string | null>`(select ${placement.materialization} ->> 'path' from ${placement} where
			${placement.workspace_id} = ${tasks.workspace_id} and ${placement.user_id} = ${sessions.created_by} and
			${placement.host_id} = ${sessions.host_id} and ${placement.status} = 'done' and
			${placement.materialization} ->> 'kind' = 'worktree' and
			${placement.repository_identity} = ${workspaces.repositories} -> 0 ->> 'repositoryIdentity' and
			${placement.materialization} ->> 'branch' = ${workspaces.repositories} -> 0 ->> 'branch')`,
			})
			.from(sessions)
			.leftJoin(tasks, eq(tasks.id, sessions.task_id))
			.leftJoin(workspaces, eq(workspaces.id, tasks.workspace_id))
	const [candidate] = await scope().where(eq(sessions.id, input.sessionId))
	if (!candidate || candidate.draft || candidate.archived) return 'stale' as const
	if (!input.capacity) return 'worker-limit' as const
	const active = await scope()
		.where(
			and(
				eq(sessions.host_id, input.hostId),
				ne(sessions.id, input.sessionId),
				// resuming is a request, not ownership. An approved action in progress keeps its slot.
				inArray(sessions.status, SESSION_RUN_OCCUPIED_STATUSES),
			),
		)
		.limit(3)
	const toScope = (row: typeof candidate): RunScope => ({
		taskId: row.taskId,
		workspaceId: row.workspaceId,
		worktree:
			row.materialized &&
			row.repositories?.length === 1 &&
			posix.isAbsolute(row.materialized) &&
			input.worktrees.some(
				(proof) =>
					proof.sessionId === row.id &&
					proof.path === row.materialized &&
					(row.worktree === proof.path ||
						(row.worktree.startsWith('~/') &&
							!!proof.homeDirectory &&
							posix.isAbsolute(proof.homeDirectory) &&
							proof.homeDirectory + row.worktree.slice(1) === proof.path)) &&
					posix.normalize(proof.path) === proof.path &&
					proof.branch === row.repositories?.[0]?.branch,
			)
				? posix.normalize(row.materialized).replace(/\/$/, '').normalize().toLowerCase()
				: null,
		name: row.name?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() || null,
		deliverables: [
			row.externalId,
			row.ticketUrl,
			row.ticketId && row.ticketRepository
				? row.ticketRepository + '#' + row.ticketId.replace(/^#/, '')
				: row.ticketId,
		]
			.filter((value): value is string => !!value?.trim())
			.map((value) => row.organizationId + ':' + ticketKey(value)),
		repositories: row.repositories ?? [],
		// Independent QA still has tools for local verification. Only the existing
		// tool-free diagnosis is proven not to be able to write outside its report.
		writer: !(
			row.agent === 'codelayer' &&
			decodeDelivery(row.delivery)?.deliverySessionIds.includes(row.id) &&
			row.labels?.some((label) => label.name === DELIVERY_DIAGNOSIS_LABEL)
		),
	})
	return sessionRunWait(toScope(candidate), active.map(toScope), input.capacity, input.writerCapacity)
}
