import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { AgentGroupEventRow } from '../conversation-stream/agent-group-event-row.ui'
import {
  mockAgentChildBash,
  mockAgentChildGrep,
  mockAgentChildRead,
  mockAgentGroup,
  mockAgentToolCall,
} from '../conversation-stream/mock-data'
import type { AgentEventGroup } from '../conversation-stream/types'

export const AgentGroupEventRowPairVariant = Schema.Literals([
  'collapsed',
  'expanded',
  'running',
  'pending',
  'focused',
  'response',
  'plain',
])
export type AgentGroupEventRowPairVariant = typeof AgentGroupEventRowPairVariant.Type

const manyChildren: AgentEventGroup = {
  ...mockAgentGroup,
  subAgentEvents: [mockAgentChildGrep, mockAgentChildRead, mockAgentChildBash],
  toolCallCount: 3,
  latestEvent: mockAgentChildBash,
}

export const agentGroupPairCase = (variant: AgentGroupEventRowPairVariant) => {
  switch (variant) {
    case 'collapsed':
      return { group: manyChildren, isExpanded: false }
    case 'expanded':
      return { group: manyChildren, isExpanded: true }
    case 'running':
      return {
        group: { ...manyChildren, parentAgent: { ...mockAgentToolCall, isCompleted: false } },
        isExpanded: false,
      }
    case 'pending':
      return { group: { ...mockAgentGroup, hasPendingApproval: true }, isExpanded: false }
    case 'focused':
      return {
        group: manyChildren,
        isExpanded: true,
        isFocused: true,
        focusedEventId: mockAgentChildRead.id,
      }
    case 'response':
      return {
        group: { ...manyChildren, finalResponse: 'All **three** searches finished; nothing else uses it.' },
        isExpanded: true,
      }
    case 'plain':
      return {
        group: {
          ...mockAgentGroup,
          parentAgent: { ...mockAgentToolCall, toolInputJson: '{"description":"Look around"}' },
        },
        isExpanded: false,
      }
  }
}

export const AgentGroupEventRowPair = Html.component({
  name: 'AgentGroupEventRowPair',
  props: Schema.Struct({ variant: AgentGroupEventRowPairVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('max-w-2xl border rounded-lg overflow-hidden').children(
      AgentGroupEventRow(h, {
        key: 'row',
        props: { ...agentGroupPairCase(h.props.variant), toolResultsByKey: {} },
        onEmit: {
          RequestedToggle: () => undefined,
          EnteredPointer: () => undefined,
          LeftPointer: () => undefined,
          RequestedModal: () => undefined,
          RequestedApprove: () => undefined,
          RequestedStartDeny: () => undefined,
          RequestedCancelDeny: () => undefined,
          RequestedSubmitDeny: () => undefined,
          RequestedOpenFile: () => undefined,
          RequestedCopy: () => undefined,
        },
      }),
    ),
})
