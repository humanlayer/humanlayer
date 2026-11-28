import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { KeyboardShortcut } from '../keyboard-shortcut.ui'

const Message = UiSchema.TaggedEnum({ Noop: {} })

export const KeyboardShortcutDemo = Html.component({
  name: 'KeyboardShortcutDemo',
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => h.div.class('flex items-center gap-4').children(
      KeyboardShortcut(h, { size: 'xs' }).children('⌘+K'),
      KeyboardShortcut(h).children('⌘+K'),
      KeyboardShortcut(h, { size: 'md' }).children('⌘+K'),
    ),
})
