// What to do with a file on disk when the cloud says something about its path. One rule decides every
// case: never destroy bytes the cloud doesn't have.

/** Hashes of one path's content. All three are in the row's format, so they can be compared. */
export interface PathFacts {
	/** The file on disk, or undefined when there is none. */
	readonly disk: string | undefined
	/** The artifact row that arrived. */
	readonly row: string
	/** What this host and the cloud last agreed on, or undefined when they never did. */
	readonly record: string | undefined
	/** The row is a save from this host, and this host has saved the path again since. */
	readonly isEarlierSave: boolean
}

export type RowDecision =
	/** Put the row's content on disk. */
	| 'write'
	/** Disk already has the row's content. Remember that the two agree. */
	| 'record'
	/**
	 * Change nothing. The disk is ahead of this row: a later save is on its way, or the next scan sends
	 * what happened here. That can be an edit, and also that an agent moved or deleted the file.
	 */
	| 'leave'
	/** Both sides changed. Keep the local file in the trash, then write the row. */
	| 'trash-then-write'

export function decideRow({ disk, row, record, isEarlierSave }: PathFacts): RowDecision {
	if (disk === undefined) return row === record || (record !== undefined && isEarlierSave) ? 'leave' : 'write'
	if (disk === row) return 'record'
	if (isEarlierSave) return 'leave'
	if (disk === record) return 'write'
	if (row === record) return 'leave'
	return 'trash-then-write'
}

export type DeleteDecision =
	/** Move the file to the trash, and forget the path. */
	| 'trash'
	/** There is no file. Forget the path. */
	| 'forget'
	/** The file holds an edit the cloud doesn't have. The next scan uploads it, which restores the artifact. */
	| 'leave'

export function decideDelete({
	disk,
	row,
	record,
	isEarlierSave,
	hasRecords,
}: PathFacts & {
	/**
	 * This host keeps records for the task. Without any, as on the first run after an upgrade, a
	 * file that differs from its deleted row is far more likely to be an old copy than a new edit.
	 */
	readonly hasRecords: boolean
}): DeleteDecision {
	if (disk === undefined) return 'forget'
	if (disk === row) return 'trash'
	if (isEarlierSave) return 'leave'
	if (disk === record) return 'trash'
	return record === undefined && !hasRecords ? 'trash' : 'leave'
}
