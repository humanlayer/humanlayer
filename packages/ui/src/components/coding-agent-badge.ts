import type { CodingAgent } from '@humanlayer/schemas/coding-agent'
import type { Html } from '@effect/ui/html'
import type { VariantProps } from 'class-variance-authority'

import { PROVIDER_LABELS, type ProviderOption } from '../constants/providers'
import { cn } from '../lib/utils'
import { Badge } from './badge'
import type { badgeVariants } from './badge.react'

export type SessionCodingAgent = CodingAgent

/**
 * Resolve the user-facing label for a session's coding agent:
 * - `claude` → "Claude Code" (HumanLayer UI / Agent SDK)
 * - `codelayer` + `codex` → "Codex"
 * - other `codelayer` sessions → "CodeLayer (<provider>)" when known, else "CodeLayer"
 * - `pi` → "pi" (the pi-humanlayer extension)
 * - `codex` → "Codex" (a Codex CLI session the codex-humanlayer plugin mirrors)
 * - `claude-code` → "Claude Code" (a session the user started, which the humanlayer Claude Code plugin mirrors)
 * - `opencode` / unknown → "OpenCode" / a humanized fallback
 */
export function getCodingAgentLabel(
  codingAgent: string | null | undefined,
  provider?: string | null,
): string {
  switch (codingAgent) {
    case 'claude':
    case 'claude-code':
      return 'Claude Code'
    case 'codelayer': {
      if (provider === 'codex') return 'Codex'
      const providerLabel = provider ? PROVIDER_LABELS[provider as ProviderOption] : undefined
      return providerLabel ? `CodeLayer (${providerLabel})` : 'CodeLayer'
    }
    case 'opencode':
      return 'OpenCode'
    case 'fold':
      return 'Fold'
    case 'pi':
      return 'pi'
    case 'codex':
      return 'Codex'
    default:
      return codingAgent ? codingAgent : 'Claude Code'
  }
}

// Compact, provider-aware label for a session's coding agent: `CodingAgentBadge(h, { codingAgent, provider?, variant?, class? })` returns the badge builder, so the caller chains attributes.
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
