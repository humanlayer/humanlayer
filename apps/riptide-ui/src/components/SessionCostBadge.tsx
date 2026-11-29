import type { SessionModelUsage } from '@humanlayer/schemas/effect/model-usage'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	SESSION_COST_BADGE_ACCESSIBLE_NAME as ACCESSIBLE_NAME,
	SessionCostBadge as SessionCostBadgeUi,
} from './SessionCostBadge.ui'

interface SessionCostBadgeProps {
	totalCostUsd?: number | null
	modelUsage?: SessionModelUsage | string | null
	className?: string
}

export const SESSION_COST_BADGE_ACCESSIBLE_NAME = ACCESSIBLE_NAME

export function SessionCostBadge({ totalCostUsd, modelUsage, className }: SessionCostBadgeProps) {
	return <Island component={SessionCostBadgeUi} props={{ totalCostUsd, modelUsage, className }} />
}
