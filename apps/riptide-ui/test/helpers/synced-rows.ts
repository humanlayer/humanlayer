import { type Collection, createCollection, type SyncConfig } from '@tanstack/db'

/** Rows on a server, in a collection that gets every change the way Electric delivers it. */
export function syncedRows<Row extends { id: string }>(initial: Row[]) {
	type Changes = Parameters<SyncConfig<Row>['sync']>[0]
	const rows = new Map<string, Row>()
	let server: Pick<Changes, 'begin' | 'write' | 'commit'> | undefined
	const send = (type: 'insert' | 'update' | 'delete', value: Row) => {
		server?.begin()
		server?.write({ type, value })
		server?.commit()
	}
	const put = (row: Row) => {
		send(rows.has(row.id) ? 'update' : 'insert', row)
		rows.set(row.id, row)
	}
	const remove = (id: string) => {
		const row = rows.get(id)
		if (!row) return
		send('delete', row)
		rows.delete(id)
	}
	const sync: SyncConfig<Row>['sync'] = ({ begin, write, commit, markReady }) => {
		server = { begin, write, commit }
		for (const row of initial) put(row)
		markReady()
	}
	const collection = createCollection({
		getKey: (row: Row) => row.id,
		startSync: true,
		sync: { sync },
	}) as unknown as Collection<Row>
	return { collection, put, remove, rows: () => [...rows.values()] }
}
