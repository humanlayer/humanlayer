import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactCommentPanel, ArtifactCommentPanelProps, ArtifactCommentPanelView, commentThreads } from '../artifact-comment-panel.ui'
import { NEW_COMMENT_KEY } from '../artifact-comment-panel'

export const ArtifactCommentPanelPairDemo = Html.component({
  name: 'ArtifactCommentPanelPairDemo',
  props: Schema.Struct({ ...ArtifactCommentPanelProps.fields, showNewComment: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { showNewComment, ...panelProps } = h.props
    const { inlineThreadsFlat, generalThreads } = commentThreads(panelProps.comments, panelProps.computedLineNumbers)
    const panelThreads = [
      ...inlineThreadsFlat,
      ...generalThreads.filter((thread) => thread.root.commented_upon_block_text != null),
    ]
    const threadEntries = panelThreads.map(
      ({ root, replies }) =>
        [
          root.id,
          [
            h.div
          .class('rounded-md border bg-card p-3 text-sm space-y-2')
          .children(
            h.p.class('font-medium').children(root.content_text),
            replies.map((reply) => h.p.key(reply.id).class('text-muted-foreground').children(reply.content_text)),
            h.textarea.attr('placeholder', 'Reply').class('w-full rounded border p-1 text-xs'),
          ),
          ],
        ] as const,
    )
    const newEntries = showNewComment
      ? [
          [
            NEW_COMMENT_KEY,
            [
              h.div
                .class('rounded-md border bg-card p-3 text-sm space-y-2')
                .children(h.textarea.attr('placeholder', 'Add a comment').class('w-full rounded border p-1 text-xs')),
            ],
          ] as const,
        ]
      : []
    const children = new Map([...threadEntries, ...newEntries])
    return ArtifactCommentPanel(h, {
      props: panelProps,
      view: (artifactCommentPanel) => ArtifactCommentPanelView(h, artifactCommentPanel, { children }),
    })
  },
})
