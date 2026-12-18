import { type Collection, createCollection, type SyncConfig } from '@tanstack/db'

/**
 * Rows on a server, in a collection that gets every change the way Electric delivers it. With `ready: false`
 * the collection is still loading its first rows until `markReady`.
 */
export function syncedRows<Row extends { id: string }>(initial: Row[], { ready = true } = {}) {
	type Changes = Parameters<SyncConfig<Row>['sync']>[0]
	const rows = new Map<string, Row>()
	let server: Pick<Changes, 'begin' | 'write' | 'commit' | 'markReady'> | undefined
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
		server = { begin, write, commit, markReady }
		for (const row of initial) put(row)
		if (ready) markReady()
	}
	const collection = createCollection({
		getKey: (row: Row) => row.id,
		startSync: true,
		sync: { sync },
	}) as unknown as Collection<Row>
	return { collection, put, remove, markReady: () => server?.markReady() }
}

type Acl = { id: string; task_id: string; permission_level: string }

/**
 * What the app has synced when the task "Checkout" shows the folder `design-tokens`, which is `tokens` in
 * the task "Design system". You can open both tasks, until you remove the organization ACL `acl`.
 */
export function syncedSharedFolder() {
	const share = {
		id: 'share',
		organization_id: 'org',
		task_id: 'checkout',
		name: 'design-tokens',
		source_task_id: 'design',
		source_path: 'tokens',
		created_by: 'user',
		created_at: 1n,
	}
	const readAccess: Acl = { id: 'acl', task_id: 'design', permission_level: 'read' }
	const artifact = (id: string, task_id: string, file_name: string, fields = {}) => ({
		id,
		task_id,
		task_slug: `${task_id}-slug`,
		file_name,
		former_names: null as string[] | null,
		storage_type: 's3',
		is_deleted: false,
		created_at: 1n,
		last_updated_at: 1n,
		resource_owner_user_id: 'owner',
		...fields,
	})
	const shares = syncedRows([share])
	const artifacts = syncedRows([
		artifact('plan', 'checkout', 'plan.md', { storage_type: 'postgres' }),
		artifact('colors', 'design', 'tokens/colors.md', { storage_type: 'postgres' }),
		artifact('logo', 'design', 'tokens/img/logo.png', { former_names: ['tokens/mark.png', 'mark.png'] }),
		artifact('notes', 'design', 'notes.md'),
		artifact('backup', 'design', 'tokens-old/colors.md'),
	])
	const tasks = syncedRows([
		{ id: 'checkout', name: 'Checkout', slug: 'checkout-slug', resource_owner_user_id: 'user' },
		{ id: 'design', name: 'Design system', slug: 'design-slug', resource_owner_user_id: 'owner' },
	])
	const organizationAcls = syncedRows([readAccess])
	const userAcls = syncedRows<Acl & { subject_user_id: string }>([])
	return {
		share,
		readAccess,
		artifact,
		shares,
		artifacts,
		organizationAcls,
		userAcls,
		collections: {
			sharedFoldersCollection: shares.collection,
			artifactsMetadataCollection: artifacts.collection,
			artifactsCollection: artifacts.collection,
			tasksCollection: tasks.collection,
			taskOrganizationAclsCollection: organizationAcls.collection,
			taskUserAclsCollection: userAcls.collection,
		},
	}
}
