import { artifactComments } from '@humanlayer/db/tables/artifact-comments'
import { artifacts } from '@humanlayer/db/tables/artifacts'
import { sharedFolders } from '@humanlayer/db/tables/shared-folders'
import { tasks } from '@humanlayer/db/tables/tasks'
import { and, type SQL, sql } from 'drizzle-orm'
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'
import { QueryBuilder } from 'drizzle-orm/pg-core'

/**
 * A condition for the WHERE clause builder.
 * Uses the actual column reference for type safety.
 */
export type WhereCondition = {
	column: PgColumn
	value: string
}

/**
 * Builds a WHERE fragment from a list of conditions using Drizzle's QueryBuilder.
 * This ensures proper SQL escaping and parameterization.
 *
 * @param table - The Drizzle table to build the query against
 * @param conditions - Array of column/value conditions to AND together
 * @returns The SQL fragment (without "WHERE") and the parameter values
 */
export function buildWhereFragment(
	table: PgTable,
	conditions: WhereCondition[],
): { fragment: string; params: unknown[] } {
	const expressions: SQL[] = conditions.map(({ column, value }) => sql`${sql.identifier(column.name)} = ${value}`)

	const queryBuilder = new QueryBuilder()
	const { sql: query, params } = queryBuilder
		.select()
		.from(table)
		.where(and(...expressions))
		.toSQL()

	// Extract just the WHERE clause content (remove "SELECT ... FROM ... WHERE ")
	const fragment = query.replace(/^SELECT .* FROM .* WHERE\s+/i, '')

	return { fragment, params }
}

/**
 * Applies a WHERE fragment and its parameters to an Electric URL.
 *
 * @param url - The Electric origin URL to modify (mutated in place)
 * @param fragment - The SQL WHERE fragment
 * @param params - The parameter values (1-indexed in the URL)
 */
export function applyWhereToUrl(url: URL, fragment: string, params: unknown[]): void {
	url.searchParams.set('where', fragment)
	for (let i = 0; i < params.length; i++) {
		url.searchParams.set(`params[${i + 1}]`, String(params[i]))
	}
}

/**
 * Build WHERE fragment with ownership OR ACL subquery conditions.
 * Uses sql.identifier() for column/table names and parameterized values.
 */

export function buildWhereFragmentWithAcl(
	table: PgTable,
	auth: { organizationId: string; userId: string },
	options?: {
		taskIdColumn?: string
		additionalConditions?: (WhereCondition | SQL)[]
	},
): { fragment: string; params: unknown[] } {
	const taskIdCol = options?.taskIdColumn ?? 'task_id'

	const orgCondition = sql`${sql.identifier('organization_id')} = ${auth.organizationId}`

	const ownershipOrAcl = sql`(
		${sql.identifier('resource_owner_user_id')} = ${auth.userId}
		OR (${sql.identifier(taskIdCol)} IS NOT NULL AND ${sql.identifier(taskIdCol)} IN (
			SELECT ${sql.identifier('task_id')} FROM ${sql.identifier('task_user_acl')}
			WHERE ${sql.identifier('subject_user_id')} = ${auth.userId}
			AND ${sql.identifier('organization_id')} = ${auth.organizationId}
		))
		OR (${sql.identifier(taskIdCol)} IS NOT NULL AND ${sql.identifier(taskIdCol)} IN (
			SELECT ${sql.identifier('task_id')} FROM ${sql.identifier('task_organization_acl')}
			WHERE ${sql.identifier('organization_id')} = ${auth.organizationId}
		))
	)`

	const additionalExpressions = (options?.additionalConditions ?? []).map((condition) =>
		'column' in condition ? sql`${sql.identifier(condition.column.name)} = ${condition.value}` : condition,
	)

	const queryBuilder = new QueryBuilder()
	const { sql: query, params } = queryBuilder
		.select()
		.from(table)
		.where(and(orgCondition, ownershipOrAcl, ...additionalExpressions))
		.toSQL()

	const fragment = query.replace(/^SELECT .* FROM .* WHERE\s+/i, '')
	return { fragment, params }
}

/**
 * Matches the artifacts in a folder, whatever characters its name has.
 *
 * Postgres answers a shape's first load, and Electric judges every later change itself. They disagree
 * about both ways to ask for a prefix. Electric (1.7.12) reads the backslash in `\_` as a character to
 * match, and Postgres compares text by the database's collation, not byte by byte. So Postgres uses
 * the pattern and Electric uses the range. The last condition tells them apart: it is true only where
 * a backslash doesn't escape. If Electric fixes that, the pattern alone decides there too.
 */
export function isInFolder(column: PgColumn, folder: string): SQL {
	const name = sql.identifier(column.name)
	const pattern = `${folder.replace(/[\\%_]/g, (character) => `\\${character}`)}/%`
	// `0` is the character after `/`.
	return sql`(
		${name} LIKE ${pattern}
		OR (
			${name} >= ${`${folder}/`} AND ${name} < ${`${folder}0`}
			AND NOT (${sql.raw(String.raw`'%' LIKE '\%'`)})
		)
	)`
}

/**
 * The folders shared with the tasks that the user can open, or with one of those tasks. A row says
 * which task a folder comes from and its path there, and nothing about what is in it.
 */
export function buildWhereFragmentForSharedFolders(
	auth: { organizationId: string; userId: string },
	taskId?: string,
): { fragment: string; params: unknown[] } {
	const taskIdColumn = sql.identifier('task_id')
	const organizationColumn = sql.identifier('organization_id')
	const canOpenTask = sql`(
		${taskIdColumn} IN (
			SELECT ${sql.identifier('id')} FROM ${sql.identifier('tasks')}
			WHERE ${sql.identifier('resource_owner_user_id')} = ${auth.userId}
			AND ${organizationColumn} = ${auth.organizationId}
		)
		OR ${taskIdColumn} IN (
			SELECT ${taskIdColumn} FROM ${sql.identifier('task_user_acl')}
			WHERE ${sql.identifier('subject_user_id')} = ${auth.userId}
			AND ${organizationColumn} = ${auth.organizationId}
		)
		OR ${taskIdColumn} IN (
			SELECT ${taskIdColumn} FROM ${sql.identifier('task_organization_acl')}
			WHERE ${organizationColumn} = ${auth.organizationId}
		)
	)`

	const { sql: query, params } = new QueryBuilder()
		.select()
		.from(sharedFolders)
		.where(
			and(
				sql`${organizationColumn} = ${auth.organizationId}`,
				canOpenTask,
				taskId === undefined ? undefined : sql`${taskIdColumn} = ${taskId}`,
			),
		)
		.toSQL()

	const fragment = query.replace(/^SELECT .* FROM .* WHERE\s+/i, '')
	return { fragment, params }
}

/**
 * Special case for tasks table - ACL lookup uses tasks.id instead of task_id
 */
export function buildWhereFragmentForTasks(auth: { organizationId: string; userId: string }): {
	fragment: string
	params: unknown[]
} {
	const orgCondition = sql`${sql.identifier('organization_id')} = ${auth.organizationId}`

	const ownershipOrAcl = sql`(
		${sql.identifier('resource_owner_user_id')} = ${auth.userId}
		OR ${sql.identifier('id')} IN (
			SELECT ${sql.identifier('task_id')} FROM ${sql.identifier('task_user_acl')}
			WHERE ${sql.identifier('subject_user_id')} = ${auth.userId}
			AND ${sql.identifier('organization_id')} = ${auth.organizationId}
		)
		OR ${sql.identifier('id')} IN (
			SELECT ${sql.identifier('task_id')} FROM ${sql.identifier('task_organization_acl')}
			WHERE ${sql.identifier('organization_id')} = ${auth.organizationId}
		)
	)`

	const queryBuilder = new QueryBuilder()
	const { sql: query, params } = queryBuilder.select().from(tasks).where(and(orgCondition, ownershipOrAcl)).toSQL()

	const fragment = query.replace(/^SELECT .* FROM .* WHERE\s+/i, '')
	return { fragment, params }
}

/**
 * Build WHERE fragment for shared artifact access via share key.
 * No user/org/ACL context — the share key maps directly to the resource.
 */
export function buildWhereFragmentForSharedArtifact(
	artifactId: string,
	shareKey: string,
): { fragment: string; params: unknown[] } {
	const queryBuilder = new QueryBuilder()
	const { sql: query, params } = queryBuilder
		.select()
		.from(artifacts)
		.where(
			and(
				sql`${sql.identifier('id')} = ${artifactId}`,
				sql`${sql.identifier('share_key')} = ${shareKey}`,
				sql`${sql.identifier('share_enabled')} = true`,
			),
		)
		.toSQL()

	const fragment = query.replace(/^SELECT .* FROM .* WHERE\s+/i, '')
	return { fragment, params }
}

/** Build a capability-authorized shape predicate scoped to one artifact's comments. */
export function buildWhereFragmentForSharedArtifactComments(artifactId: string): {
	fragment: string
	params: unknown[]
} {
	return buildWhereFragment(artifactComments, [{ column: artifactComments.artifact_id, value: artifactId }])
}
