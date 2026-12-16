import { onlineHosts } from '@humanlayer/db/tables/online-hosts'
import { findHostModelCatalogEntry, HostModelCatalogSchema } from '@humanlayer/schemas/zod/model-catalog'
import { and, eq } from 'drizzle-orm'
import type { PgDatabase } from 'drizzle-orm/pg-core'
import type { PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js'

export async function hostModelEntry(
	db: PgDatabase<PostgresJsQueryResultHKT>,
	auth: { userId: string; organizationId: string },
	selection: {
		hostId?: string | null
		codingAgent?: string | null
		provider?: string | null
		model?: string | null
		effort?: string | null
		fastMode?: boolean | null
	},
) {
	const { hostId, codingAgent, provider, model, effort, fastMode } = selection
	if (!hostId || !model || codingAgent !== 'codelayer' || provider !== 'codex' || (effort == null && !fastMode))
		return null
	const [host] = await db
		.select({ catalog: onlineHosts.supported_models })
		.from(onlineHosts)
		.where(
			and(
				eq(onlineHosts.host_id, hostId),
				eq(onlineHosts.organization_id, auth.organizationId),
				eq(onlineHosts.user_id, auth.userId),
				eq(onlineHosts.status, 'online'),
			),
		)
		.limit(1)
	const parsed = HostModelCatalogSchema.safeParse(host?.catalog)
	return parsed.success ? findHostModelCatalogEntry(parsed.data, provider, model) : null
}
