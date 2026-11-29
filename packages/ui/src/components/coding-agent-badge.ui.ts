import type { Html } from '@effect/ui/html'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'
import { Badge } from './badge.ui'
import type { badgeVariants } from './badge'
import { getCodingAgentLabel } from './coding-agent-badge'

// Compact, provider-aware label for a session's coding agent: `CodingAgentBadge(h, { codingAgent, provider?, variant?, class? })` returns the badge builder, so the caller chains attributes. `getCodingAgentLabel` stays in the React file.
export const CodingAgentBadge = <Msg>(
  h: Html.H<Msg>,
  input: VariantProps<typeof badgeVariants> & {
    readonly codingAgent: string | null | undefined
    readonly provider?: string | null | undefined
    readonly class?: string | undefined
  },
) =>
  Badge(h, {
    variant: input.variant ?? 'outline',
    class: cn('font-mono text-[10px] uppercase tracking-wider', input.class),
  }).children(getCodingAgentLabel(input.codingAgent, input.provider))
