import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { WorkspaceTabPure } from '../workspace-tab-pure.ui'
import type { WorkspaceTreeNode } from '../workspace-tab-pure'

const NodeSchema = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  description: Schema.optional(Schema.String),
  primary: Schema.optional(Schema.Boolean),
  kind: Schema.Literals(['root', 'repo']),
})

const WorkspaceTabPurePairMessage = UiSchema.TaggedEnum({
  ClickedNode: { id: Schema.String },
  ClickedCopyNode: { id: Schema.String },
})

export const WorkspaceTabPurePairDemo = Html.component({
  name: 'WorkspaceTabPurePairDemo',
  props: Schema.Struct({
    nodes: Schema.Array(NodeSchema),
    rawState: Schema.String,
    interactive: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: WorkspaceTabPurePairMessage,
}).make({
  init: () => ({}),
  update: {
    ClickedNode: ($) => $.model,
    ClickedCopyNode: ($) => $.model,
  },
  view: (h) => {
    const nodes: WorkspaceTreeNode[] = h.props.nodes.map((node) => ({ ...node }))
    return WorkspaceTabPure(h, {
      nodes,
      rawState: h.props.rawState,
      onNodeClick: h.props.interactive ? (node) => WorkspaceTabPurePairMessage.ClickedNode({ id: node.id }) : undefined,
      onCopyNode: h.props.interactive ? (node) => WorkspaceTabPurePairMessage.ClickedCopyNode({ id: node.id }) : undefined,
      renderRepoSuffix: h.props.interactive
        ? (node) => (node.primary ? h.span.class('text-xs text-muted-foreground').children('suffix') : undefined)
        : undefined,
      renderRepoDetails: h.props.interactive
        ? (node) => (node.primary ? h.div.class('pl-6 text-xs text-muted-foreground').children('details') : undefined)
        : undefined,
    })
  },
})
