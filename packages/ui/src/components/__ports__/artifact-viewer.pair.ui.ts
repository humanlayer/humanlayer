import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactViewer, ArtifactViewerTabs, ContentCopyAction, ContentCopyButton } from '../artifact-viewer.ui'
import type { ArtifactViewMode } from '../artifact-viewer'

const Message = UiSchema.TaggedEnum({
  ClickedControl: { name: Schema.String },
  ChangedTab: { value: Schema.Literals(['rendered', 'raw', 'diff']) },
})

const ViewMode = Schema.Literals(['rendered', 'raw', 'diff'])

export const ArtifactViewerPairDemo = Html.component({
  name: 'ArtifactViewerPairDemo',
  props: Schema.Struct({
    content: Schema.String,
    fileName: Schema.optional(Schema.String),
    imageUrl: Schema.optional(Schema.String),
    htmlSrcDoc: Schema.optional(Schema.String),
    storageType: Schema.optional(Schema.String),
    defaultView: Schema.optional(ViewMode),
    controlled: Schema.optional(Schema.Boolean),
    chrome: Schema.optional(Schema.Boolean),
    hideHeader: Schema.optional(Schema.Boolean),
    noBorder: Schema.optional(Schema.Boolean),
    isFullscreen: Schema.optional(Schema.Boolean),
    showResizeHotkeys: Schema.optional(Schema.Boolean),
    showHotkeyHints: Schema.optional(Schema.Boolean),
    showDownloadButton: Schema.optional(Schema.Boolean),
    searchQuery: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({ tab: ViewMode }),
  message: Message,
}).make({
  init: () => ({ tab: 'raw' as const }),
  update: {
    ClickedControl: ($) => $.model,
    ChangedTab: ($, { value }) => $.evolve({ tab: value }),
  },
  view: (h, model) => {
    const { props } = h
    const chrome = props.chrome === true
    return ArtifactViewer(h, {
      content: props.content,
      fileName: props.fileName,
      imageUrl: props.imageUrl,
      htmlSrcDoc: props.htmlSrcDoc,
      storageType: props.storageType,
      defaultView: props.defaultView,
      tabValue: props.controlled === true ? model.tab : undefined,
      onTabValueChange: (value) => Message.ChangedTab({ value }),
      hideHeader: props.hideHeader,
      noBorder: props.noBorder,
      isFullscreen: props.isFullscreen,
      showResizeHotkeys: props.showResizeHotkeys,
      showHotkeyHints: props.showHotkeyHints,
      showDownloadButton: props.showDownloadButton,
      searchQuery: props.searchQuery,
      onExpand: chrome ? Message.ClickedControl({ name: 'expand' }) : undefined,
      onCollapse: chrome ? Message.ClickedControl({ name: 'collapse' }) : undefined,
      onClose: chrome ? Message.ClickedControl({ name: 'close' }) : undefined,
      onFullscreen: chrome ? Message.ClickedControl({ name: 'fullscreen' }) : undefined,
      onSearchToggleRequest: chrome ? Message.ClickedControl({ name: 'search' }) : undefined,
    })
  },
})

export const ArtifactViewerTabsPairDemo = Html.component({
  name: 'ArtifactViewerTabsPairDemo',
  props: Schema.Struct({
    fileName: Schema.optional(Schema.String),
    size: Schema.optional(Schema.Literals(['sm', 'default'])),
    variant: Schema.optional(Schema.Literals(['boxed', 'underline'])),
  }),
  model: Schema.Struct({ tab: ViewMode }),
  message: Message,
}).make({
  init: () => ({ tab: 'rendered' as const }),
  update: {
    ClickedControl: ($) => $.model,
    ChangedTab: ($, { value }) => $.evolve({ tab: value }),
  },
  view: (h, model) =>
    h.div.class('h-9 flex items-center').children(
      ArtifactViewerTabs(h, {
        value: model.tab as ArtifactViewMode,
        onValueChange: (value) => Message.ChangedTab({ value }),
        fileName: h.props.fileName,
        size: h.props.size,
        variant: h.props.variant,
      }),
    ),
})

export const ContentCopyPairDemo = Html.component({
  name: 'ContentCopyPairDemo',
  props: Schema.Struct({ shared: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex items-center gap-2 pl-24').children(
      h.props.shared
        ? ContentCopyAction(h, {
            key: 'action',
            props: { content: 'copied text' },
            view: (action) =>
              h.div
                .class('flex items-center gap-2')
                .children(
                  ContentCopyButton(h, { key: 'inline', action }),
                  ContentCopyButton(h, { key: 'large', action, class: 'h-8 w-8 [&_svg]:size-4' }),
                ),
          })
        : ContentCopyButton(h, { key: 'owned', content: 'copied text' }),
    ),
})
