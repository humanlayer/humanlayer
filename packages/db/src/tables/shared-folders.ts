import { sql } from 'drizzle-orm'
import { bigint, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { createInsertSchema, createSelectSchema } from 'drizzle-zod'
import { uuidv7 } from 'uuidv7'

import { organizations } from './organizations'
import { tasks } from './tasks'

/**
 * A folder of one task that shows up, read-only, in another. It grants no access: whoever reads the
 * files needs read access to the source task.
 */
export const sharedFolders = pgTable(
	'shared_folders',
	{
		id: uuid()
			.primaryKey()
			.default(sql`uuidv7()`)
			.$defaultFn(() => uuidv7()),

		organization_id: uuid('organization_id')
			.references(() => organizations.id, { onDelete: 'cascade' })
			.notNull(),

		/** The task the folder is shared with. */
		task_id: uuid('task_id')
			.references(() => tasks.id, { onDelete: 'cascade' })
			.notNull(),

		/** What the folder is called in that task. */
		name: text('name').notNull(),

		source_task_id: uuid('source_task_id')
			.references(() => tasks.id, { onDelete: 'cascade' })
			.notNull(),

		/** The folder in the source task, without a slash at the end: `screenshots`. */
		source_path: text('source_path').notNull(),

		created_by: text('created_by').notNull(),

		created_at: bigint('created_at', { mode: 'bigint' })
			.notNull()
			.default(sql`(extract(epoch from now()) * 1000)::bigint`)
			.$defaultFn(() => BigInt(Date.now())),
	},
	(t) => [
		unique('shared_folders_org_task_name_unique').on(t.organization_id, t.task_id, t.name),
		// Deleting a source task looks these up by this column alone; the index above can't serve that.
		index('shared_folders_source_task_id_idx').on(t.source_task_id),
	],
)

export const sharedFolderSelectSchema = createSelectSchema(sharedFolders)
export const sharedFolderInsertSchema = createInsertSchema(sharedFolders)
export type SharedFolder = typeof sharedFolders.$inferSelect
export type NewSharedFolder = typeof sharedFolders.$inferInsert
