import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactCommentActionsMenu } from '../../artifact-viewer-v2/comments/ArtifactCommentActionsMenu.ui'
import { ArtifactSelectionToolbar } from '../../artifact-viewer-v2/comments/ArtifactSelectionToolbar.ui'

export const ArtifactCommentControlsVariant = Schema.Literals(['menu-both', 'menu-edit', 'menu-delete', 'toolbar'])

export const TOOLBAR_RECT = { top: 120, left: 200, width: 100, right: 300 }

export const ArtifactCommentControlsDemo = Html.component({
  name: 'ArtifactCommentControlsDemo',
  props: Schema.Struct({ variant: ArtifactCommentControlsVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { variant } = h.props
    if (variant === 'toolbar') {
      return h.div.class('h-48 w-[500px]').children(
        ArtifactSelectionToolbar(h, {
          selectionToolbar: { rect: TOOLBAR_RECT },
          commentSelection: () => undefined,
          dismissSelection: () => undefined,
          submitVerdict: () => undefined,
        }),
      )
    }
    return h.div.class('flex h-48 w-[300px] justify-end p-4').children(
      ArtifactCommentActionsMenu(h, {
        parent: h.div.class('artifact-viewer-v2-comment-actions-slot'),
        onEdit: variant === 'menu-delete' ? undefined : () => undefined,
        onDelete: variant === 'menu-edit' ? undefined : () => undefined,
      }),
    )
  },
})
