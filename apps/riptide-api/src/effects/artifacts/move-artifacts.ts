import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'

import { type Artifact, artifacts } from '@humanlayer/db/tables/artifacts'
import { isInSharedFolder } from '@humanlayer/riptide-api-contract/lib/filename-validation'
import { and, eq, inArray, type SQL } from 'drizzle-orm'
import { Effect } from 'effect'
import { hash as hashText } from 'ohash'

import { getTransactionId, requireTaskEditPermission } from '../services/postgres/helpers'
import type { PostgresTransaction } from '../services/postgres/postgres-db.service'
import { keyForVersion } from './blob-storage'
import { saveArtifact, type SaveArtifactInput } from './save-artifact'
import { listSharedFolders } from './shared-folders'
import { deleteArtifacts, sameContentTime } from './trash'

interface Move {
	artifactId: string
	from: string
	/** Already normalized. */
	to: string
	/** Where earlier calls of this host may have put the artifact. */
	maybeAt?: readonly string[]
}

interface FolderChanges {
	taskId: string
	userId: string
	organizationId: string
	moves: readonly Move[]
	/** The hash is of the content that the host's file had. */
	deletes: readonly { artifactId: string; path: string; contentHash: string; maybeAt?: readonly string[] }[]
}

/** Hosts skip everything in the trash folder, so none of them sees an artifact that is between two names. */
const temporaryName = () => `.trash/moving-${randomUUID()}`

/**
 * Moves and deletes artifacts to match what happened in a host's task folder. The host may be out of
 * date, so an entry counts only while its artifact is still at the path the host saw it at, or where the
 * host asked to move it without hearing the answer. A delete counts only while the artifact still has the content the host saw. A move takes newer content along.
 *
 * A moved artifact keeps its ID, and so its comments, versions and public link. If another artifact
 * already has the name, that one gets the content as a new version and the moved one goes to the trash.
 * A move into a folder that another task shares with this one is skipped.
 */
export const applyFolderChanges = Effect.fn('artifacts.apply_folder_changes')(function* (
	tx: PostgresTransaction,
	{ moves, deletes, ...request }: FolderChanges,
) {
	const task = yield* requireTaskEditPermission(tx, request)
	const inThisTask = and(eq(artifacts.task_id, task.id), eq(artifacts.organization_id, task.organization_id))
	// Text can be up to 10 MB, so only the rows that need it are read with it.
	const rows = yield* tx.query(tx.client.select(planColumns).from(artifacts).where(inThisTask))
	const toDelete = new Set(deletes.map(({ artifactId }) => artifactId))
	const textToDelete = rows.filter((row) => row.storage_type !== 's3' && toDelete.has(row.id))
	const texts = yield* readFully(tx, inThisTask, textToDelete)
	const hostHashes = new Map(texts.map((row) => [row.id, hashText(row.content)]))

	const shared = yield* listSharedFolders(tx, task)
	const allowedMoves = moves.filter(({ to }) => !shared.some((folder) => isInSharedFolder(to, folder.name)))
	const plan = planChanges(rows, allowedMoves, deletes, hostHashes)

	const replaced = yield* readFully(
		tx,
		inThisTask,
		plan.replacements.map(({ row }) => row),
	)
	const fullRows = new Map(replaced.map((row) => [row.id, row]))
	for (const { row, onto } of plan.replacements) {
		const full = fullRows.get(row.id)
		if (!full) return yield* Effect.die(new Error('A locked task lost an artifact'))
		const uploadedTo = (yield* keyAfterMove(task, full)) ?? undefined
		yield* saveArtifact(tx, {
			task,
			path: onto.file_name,
			author: request.userId,
			content: contentOf(full, uploadedTo),
		})
	}
	const trashed = [...plan.deleted, ...plan.replacements].map(({ row }) => row.id)
	if (trashed.length > 0) yield* deleteArtifacts(tx, { ...request, artifactIds: trashed })
	yield* renameArtifacts(tx, task, plan.renames)

	return {
		moved: [
			...plan.replacements.map(({ onto }) => ({ artifactId: onto.id, path: onto.file_name })),
			...[...plan.renames, ...plan.alreadyMoved].map(({ row, to }) => ({ artifactId: row.id, path: to })),
		],
		deleted: plan.deleted.map(({ row, path }) => ({ artifactId: row.id, path })),
		transactionId: yield* getTransactionId(tx),
	}
})

/** What the plan needs of every artifact in the task. */
const planColumns = {
	id: artifacts.id,
	file_name: artifacts.file_name,
	former_names: artifacts.former_names,
	is_deleted: artifacts.is_deleted,
	storage_type: artifacts.storage_type,
	content_hash: artifacts.content_hash,
	s3_key: artifacts.s3_key,
}
type PlanRow = { [K in keyof typeof planColumns]: Artifact[K] }

/** The whole rows of these artifacts. */
function readFully(tx: PostgresTransaction, inThisTask: SQL | undefined, rows: readonly PlanRow[]) {
	if (rows.length === 0) return Effect.succeed([])
	const ids = rows.map(({ id }) => id)
	return tx.query(
		tx.client
			.select()
			.from(artifacts)
			.where(and(inThisTask, inArray(artifacts.id, ids))),
	)
}

interface Rename {
	row: PlanRow
	to: string
}

function planChanges(
	rows: readonly PlanRow[],
	moves: FolderChanges['moves'],
	deletes: FolderChanges['deletes'],
	/** The hash that a host has for the text of each text artifact that the host deleted. */
	hostHashes: ReadonlyMap<string, string>,
): {
	replacements: { row: PlanRow; onto: PlanRow }[]
	renames: Rename[]
	/** A call whose answer was lost did these, or another host did. */
	alreadyMoved: Rename[]
	/** With the path that the host knows. */
	deleted: { row: PlanRow; path: string }[]
} {
	const byId = new Map(rows.map((row) => [row.id, row]))
	const byPath = new Map(rows.map((row) => [row.file_name, row]))
	const liveAt = (artifactId: string, paths: readonly string[]) => {
		const row = byId.get(artifactId)
		return row && !row.is_deleted && paths.includes(row.file_name) ? row : undefined
	}

	const leaving = new Set<string>()
	const targets = new Set<string>()
	const accepted: Rename[] = []
	const alreadyMoved: Rename[] = []
	for (const { artifactId, from, to, maybeAt = [] } of moves) {
		const row = liveAt(artifactId, [from, ...maybeAt])
		if (!row || from === to || leaving.has(artifactId) || targets.has(to)) continue
		targets.add(to)
		if (row.file_name === to) {
			alreadyMoved.push({ row, to })
			continue
		}
		leaving.add(artifactId)
		accepted.push({ row, to })
	}
	const deleted: { row: PlanRow; path: string }[] = []
	for (const { artifactId, path, contentHash, maybeAt = [] } of deletes) {
		const row = liveAt(artifactId, [path, ...maybeAt])
		if (!row || leaving.has(artifactId) || contentHashOf(row, hostHashes) !== contentHash) continue
		leaving.add(artifactId)
		deleted.push({ row, path })
	}

	const replacements: { row: PlanRow; onto: PlanRow }[] = []
	const renames: Rename[] = []
	for (const move of accepted) {
		const onto = byPath.get(move.to)
		if (!onto || onto.is_deleted || leaving.has(onto.id)) renames.push(move)
		else replacements.push({ row: move.row, onto })
	}
	// An artifact in the trash still has its name, so it makes way for the one that moves there.
	const moving = new Set(renames.map(({ row }) => row.id))
	const taken = new Set([...byPath.keys(), ...targets])
	for (const { to } of [...renames]) {
		const inTrash = byPath.get(to)
		if (!inTrash || moving.has(inTrash.id)) continue
		const free = freeName(to, taken)
		taken.add(free)
		renames.unshift({ row: inTrash, to: free })
	}
	return { replacements, renames, alreadyMoved, deleted }
}

/** `shots/a.png` becomes `shots/a (2).png`. */
function freeName(path: string, taken: ReadonlySet<string>): string {
	const { dir, name, ext } = posix.parse(path)
	for (let number = 2; ; number++) {
		const candidate = posix.join(dir, `${name} (${number})${ext}`)
		if (!taken.has(candidate)) return candidate
	}
}

/**
 * The hash that a host has for this content. The `content_hash` of an older text row can be wrong, so
 * hosts hash the text themselves, and so does `applyFolderChanges` before it plans.
 */
const contentHashOf = (row: PlanRow, hostHashes: ReadonlyMap<string, string>) =>
	row.storage_type === 's3' ? row.content_hash : hostHashes.get(row.id)

/** `uploadedTo` is where the bytes are now, from {@link keyAfterMove}. */
function contentOf(row: Artifact, uploadedTo: string | undefined): SaveArtifactInput['content'] {
	if (row.storage_type !== 's3')
		return { text: row.content, frontmatter: row.frontmatter, type: row.content_type ?? undefined }
	const size = row.file_size_bytes === null ? null : Number(row.file_size_bytes)
	return { blob: { hash: row.content_hash, type: row.content_type, size, uploadedTo } }
}

/**
 * Where an artifact's bytes go when it leaves its name. An older app can have a URL for the name's key
 * for 15 minutes, and then save a new file there, so bytes at a name key get a copy, as a version's do.
 * The copy happens while the task is locked, which holds up the task's other saves while it runs.
 */
const keyAfterMove = (task: { id: string; organization_id: string }, row: Pick<Artifact, 's3_key' | 'content_hash'>) =>
	row.s3_key ? keyForVersion(task, { s3Key: row.s3_key, contentHash: row.content_hash }) : Effect.succeed(null)

/** Two artifacts can't share a name even for a moment, so one waits for its new name to be free. */
const renameArtifacts = Effect.fn('artifacts.rename')(function* (
	tx: PostgresTransaction,
	task: { id: string; organization_id: string },
	renames: readonly Rename[],
) {
	// Storage copies the bytes itself, so a few copies at once cost the lock less time than one at a time.
	const keys = new Map(
		yield* Effect.forEach(
			renames,
			({ row }) => Effect.map(keyAfterMove(task, row), (key) => [row.id, key] as const),
			{ concurrency: 8 },
		),
	)
	const setName = (
		artifactId: string,
		columns: { file_name: string; former_names?: string[]; s3_key?: string | null },
	) =>
		tx.query(
			tx.client
				.update(artifacts)
				.set({ ...sameContentTime, ...columns })
				.where(eq(artifacts.id, artifactId)),
		)
	const rename = ({ row, to }: Rename) => {
		const earlier = (row.former_names ?? []).filter((name) => name !== row.file_name && name !== to)
		return setName(row.id, { file_name: to, former_names: [...earlier, row.file_name], s3_key: keys.get(row.id) })
	}

	const waiting = new Map(renames.map((move) => [move.row.file_name, move]))
	const betweenNames: Rename[] = []
	while (waiting.size > 0) {
		const ready = [...waiting.values()].filter(({ to }) => !waiting.has(to))
		for (const move of ready) {
			yield* rename(move)
			waiting.delete(move.row.file_name)
		}
		// Only files that swapped names are left, so one of them steps aside for the others.
		const [first] = ready.length > 0 ? [] : waiting.values()
		if (first) {
			yield* setName(first.row.id, { file_name: temporaryName() })
			waiting.delete(first.row.file_name)
			betweenNames.push(first)
		}
	}
	yield* Effect.forEach(betweenNames, rename, { discard: true })
})
