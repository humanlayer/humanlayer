import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { HotkeyHelpGroup } from '../hotkey-help-modal'
import { HotkeyHelpModal, Keycap } from '../hotkey-help-modal.ui'

export const pairGroups: readonly HotkeyHelpGroup[] = [
  {
    label: 'Global',
    scope: 'anywhere',
    shortcuts: [
      { label: 'Open command palette', display: { mac: { combination: ['⌘', 'K'] }, nonMac: { combination: ['Ctrl', 'K'] } } },
      { label: 'Go to inbox', display: { mac: { sequence: ['g', 'i'] }, nonMac: { sequence: ['g', 'i'] } } },
    ],
  },
  {
    label: 'Session',
    shortcuts: [
      {
        label: 'Archive',
        display: {
          mac: { alternatives: [['⌘', 'E'], ['E']] },
          nonMac: { alternatives: [['Ctrl', 'E'], ['E']] },
        },
      },
    ],
  },
]

export const HotkeyHelpModalPairDemo = Html.component({
  name: 'HotkeyHelpModalPairDemo',
  props: Schema.Struct({ withChildren: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Schema.Struct({ _tag: Schema.Literal('ChangedOpen'), open: Schema.Boolean }),
}).make({
  init: () => ({ open: true }),
  update: ($, message) => $.evolve({ open: message.open }),
  view: (h, model) =>
    h.div.children(
      HotkeyHelpModal(h, {
        open: model.open,
        onOpenChange: (open) => ({ _tag: 'ChangedOpen' as const, open }),
        groups: pairGroups,
        platform: 'mac',
        children: h.props.withChildren ? [h.div.class('mb-2 text-xs').children('Playground slot')] : undefined,
      }),
    ),
})

export const KeycapPairDemo = Html.component({
  name: 'KeycapPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex items-center gap-2 p-4').children(
      Keycap(h).children('Esc'),
      Keycap(h, { size: 'md' }).children('R'),
      Keycap(h, { class: 'text-destructive' }).children('⌘'),
    ),
})
