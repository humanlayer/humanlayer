import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CloudDownloadSyncIcon, CloudSyncIcon } from '../cloud-sync-icon.ui'

export const CloudSyncIconPair = Html.component({
  name: 'CloudSyncIconPair',
  props: Schema.Struct({ kind: Schema.Literals(['sync', 'download']), size: Schema.optional(Schema.Number), class: Schema.optional(Schema.String) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.props.kind === 'sync'
      ? CloudSyncIcon(h, { size: h.props.size, class: h.props.class })
      : CloudDownloadSyncIcon(h, { size: h.props.size, class: h.props.class }),
})
