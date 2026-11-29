import { UiSchema } from '@effect/ui'
import { Html, HtmlFiles } from '@effect/ui/html'
import { Schema } from 'effect'
import { FolderOpen } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'

export const AttachFileButtonProps = Schema.Struct({
  disabled: Schema.optional(Schema.Boolean),
})

export const AttachFileButtonEvents = UiSchema.TaggedEnum({ Picked: { files: Schema.Array(Schema.instanceOf(File)) } })

const AttachFileButtonMessage = UiSchema.TaggedEnum({
  ClickedAttachFileButton: {},
  CompletedPickFiles: { files: Schema.Array(Schema.instanceOf(File)) },
})

// Draw it as `AttachFileButton(h, { props: { disabled? }, onEmit: { Picked: ({ files }) => msg } })`.
// The React version drew a hidden file input beside the button; a view is one node, so the picker is `HtmlFiles.pick`, which opens a detached input.
export const AttachFileButton = Html.component({
  name: 'AttachFileButton',
  props: AttachFileButtonProps,
  model: Schema.Struct({}),
  message: AttachFileButtonMessage,
  events: AttachFileButtonEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedAttachFileButton: ($) =>
      $.run(HtmlFiles.pick(({ files }) => AttachFileButtonMessage.CompletedPickFiles({ files }), { multiple: true })),
    CompletedPickFiles: ($, { files }) =>
      files.length > 0 ? $.emit(AttachFileButtonEvents.Picked({ files })) : $.model,
  },
  view: (h) =>
    Tooltip(h, {
      props: {},
      view: (tooltip) =>
        TooltipTrigger(
          tooltip,
          Button(h, { size: 'sm', variant: 'ghost', class: 'h-7 px-2' })
            .on('click', AttachFileButtonMessage.ClickedAttachFileButton())
            .disabled(h.props.disabled === true),
        ).children(
          Icon(h, 'FolderOpen', FolderOpen, { class: 'h-3.5 w-3.5' }),
          TooltipContent(h, tooltip, { children: [h.p.children('Attach files')] }),
        ),
    }),
})
