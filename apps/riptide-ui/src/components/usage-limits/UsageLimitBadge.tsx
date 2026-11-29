import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { UsageLimitBadge as UsageLimitBadgeUi } from './UsageLimitBadge.ui'

interface UsageLimitBadgeProps {
	limits: ClaudeUsageLimits | null | undefined
	hostName?: string | null
	className?: string
}

export function UsageLimitBadge({ limits, hostName, className }: UsageLimitBadgeProps) {
	return <Island component={UsageLimitBadgeUi} props={{ limits, hostName, className }} />
}
