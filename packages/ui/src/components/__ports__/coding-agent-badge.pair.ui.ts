import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CodingAgentBadge } from '../coding-agent-badge.ui'

export const CodingAgentBadgePairDemo = Html.component({
  name: 'CodingAgentBadgePairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex flex-wrap items-center gap-2 p-4').children(
      CodingAgentBadge(h, { codingAgent: 'claude' }),
      CodingAgentBadge(h, { codingAgent: 'codelayer', provider: 'codex' }),
      CodingAgentBadge(h, { codingAgent: 'codelayer', provider: 'anthropic' }),
      CodingAgentBadge(h, { codingAgent: 'codelayer' }),
      CodingAgentBadge(h, { codingAgent: 'opencode', variant: 'secondary' }),
      CodingAgentBadge(h, { codingAgent: 'pi', variant: 'outline', class: 'text-xs' }),
      CodingAgentBadge(h, { codingAgent: null }),
      CodingAgentBadge(h, { codingAgent: 'mystery-agent', variant: 'destructive' }),
    ),
})
