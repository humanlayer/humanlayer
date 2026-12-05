import { TOKEN_USE_MEASURES } from '@humanlayer/riptide-api-contract/api/metrics/tokenUseByTask'
import { CodingAgentZodSchema } from '@humanlayer/schemas/coding-agent'
import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

import { DEFAULT_LENS } from '@/components/metrics/lenses'
import { METRICS_BUCKETS } from '@/components/metrics/range'
import { DEFAULT_TOKEN_USE_LENS, TOKEN_USE_LENSES, TOKEN_USE_SPLITS } from '@/components/metrics/tokenUse'

export const METRICS_TABS = ['efficiency', 'workflow', 'tasks', 'adoption'] as const
export type MetricsTab = (typeof METRICS_TABS)[number]
const DEFAULT_TAB: MetricsTab = 'efficiency'

export const TAB_LABELS: Record<MetricsTab, string> = {
	efficiency: 'Efficiency',
	workflow: 'Workflow',
	tasks: 'Tasks',
	adoption: 'Adoption',
}

// Mirrors the usersScatter contract's caps. Also applied in `setSearch`: the schema's `.catch`
// drops the whole array on overflow, so an unclamped write would clear every filter.
export const SCATTER_FILTER_CAPS = { models: 32, agents: 32, repos: 64 } as const

// `catch`, not just `default`: a hand-mangled query string falls back instead of blowing up the
// route. `weeks` is read but never written, so links that carry it keep resolving.
export const advancedMetricsSearchSchema = z.object({
	tab: z.enum(METRICS_TABS).default(DEFAULT_TAB).catch(DEFAULT_TAB),
	lens: z.enum(['commits', 'kloc', 'prs']).default(DEFAULT_LENS).catch(DEFAULT_LENS),
	from: z.string().optional().catch(undefined),
	to: z.string().optional().catch(undefined),
	bucket: z.enum(METRICS_BUCKETS).optional().catch(undefined),
	weeks: z.number().int().min(4).max(12).optional().catch(undefined),
	tokenLens: z.enum(TOKEN_USE_LENSES).default(DEFAULT_TOKEN_USE_LENS).catch(DEFAULT_TOKEN_USE_LENS),
	tokenMeasure: z.enum(TOKEN_USE_MEASURES).default('tokens').catch('tokens'),
	tokenSplit: z.enum(TOKEN_USE_SPLITS).default('none').catch('none'),
	tokenSearch: z.string().max(200).default('').catch(''),
	models: z.array(z.string().min(1).max(256)).max(SCATTER_FILTER_CAPS.models).optional().catch(undefined),
	agents: z.array(CodingAgentZodSchema).max(SCATTER_FILTER_CAPS.agents).optional().catch(undefined),
	repos: z.array(z.string().min(1).max(512)).max(SCATTER_FILTER_CAPS.repos).optional().catch(undefined),
})

// Empty is `undefined`, not `[]`, so the URL carries no filter param. Over-cap keeps the first N;
// the schema's `.catch` would drop them all.
export function cappedFilter<T>(values: readonly T[] | undefined, cap: number): T[] | undefined {
	return values?.length ? values.slice(0, cap) : undefined
}

export const Route = createFileRoute('/admin/advanced-metrics')({
	validateSearch: advancedMetricsSearchSchema,
})
