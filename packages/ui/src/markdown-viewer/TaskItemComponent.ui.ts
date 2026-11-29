import type { Html } from '@effect/ui/html'

import { Checkbox } from '../components/checkbox.ui'

// The task list item of the markdown editor: tiptap's `NodeViewWrapper as="li"` and `NodeViewContent` drawn as the elements they render. Tiptap fills the `data-node-view-content` div.
// Call: `TaskItemComponent(h, { checked: node.attrs.checked })`.
export const TaskItemComponent = <Msg>(h: Html.H<Msg>, input: { readonly checked: boolean }) =>
  h.li
    .attrs({ 'data-node-view-wrapper': '', 'data-type': 'taskItem', 'data-checked': String(input.checked) })
    .style({ whiteSpace: 'normal' })
    .children(
      h.label
        .attr('contenteditable', 'false')
        .children(Checkbox(h, { checked: input.checked, disabled: true, class: 'mt-0.5' })),
      h.div.children(h.div.attrs({ 'data-node-view-content': '' }).style({ whiteSpace: 'pre-wrap' })),
    )
