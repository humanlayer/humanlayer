import { integer, pgTable, text, uuid } from 'drizzle-orm/pg-core'

import { sessions } from './sessions'

/** The locked session remains the capacity reservation. Keep only its latest attempt identity. */
export const sessionRunClaims = pgTable('session_run_claims', {
	session_id: uuid()
		.primaryKey()
		.references(() => sessions.id, { onDelete: 'cascade' }),
	attempt_id: uuid().notNull(),
	num_events: integer().notNull(),
	request_status: text().notNull(),
})
