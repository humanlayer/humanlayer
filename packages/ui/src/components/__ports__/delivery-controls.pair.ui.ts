import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { BulkDeliveryControl } from '../../artifact-viewer-v2/delivery/BulkDeliveryControl.ui'
import { ThreadDeliveryControl } from '../../artifact-viewer-v2/delivery/ThreadDeliveryControl.ui'

export const DeliveryControlsVariant = Schema.Literals([
  'bulk-send-and-resolve',
  'bulk-send',
  'bulk-queued-pending',
  'bulk-copy',
  'bulk-error',
  'bulk-recovery',
  'bulk-narrow',
  'bulk-menu-only',
  'bulk-menu-only-pending',
  'thread-send',
  'thread-send-resolve-mode',
  'thread-pending',
  'thread-copy',
  'thread-error',
  'thread-compact',
  'thread-compact-narrow',
  'thread-no-mode-menu',
])

const send = { kind: 'send', sessionId: 'session-1' } as const
const queue = { kind: 'queue', sessionId: 'session-1' } as const
const copy = { kind: 'copy' } as const

export const DeliveryControlsDemo = Html.component({
  name: 'DeliveryControlsDemo',
  props: Schema.Struct({ variant: DeliveryControlsVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const none = () => undefined
    const bulk = (input: { mode?: 'send' | 'send-and-resolve'; pending?: boolean; error?: string; narrow?: boolean; menuOnly?: boolean; recovery?: boolean; queue?: boolean }) =>
      BulkDeliveryControl(h, {
        capability: input.queue ? queue : send,
        mode: input.mode ?? 'send-and-resolve',
        count: 4,
        pending: input.pending,
        error: input.error,
        onDeliver: none,
        onModeChange: none,
        onResolveSentComments: input.recovery ? none : undefined,
        isNarrow: input.narrow,
        menuOnly: input.menuOnly,
      })
    const thread = (input: { copy?: boolean; pending?: boolean; error?: string; mode?: 'send' | 'send-and-resolve'; compact?: boolean; noMode?: boolean }) =>
      input.copy
        ? ThreadDeliveryControl(h, { capability: copy, onCopy: none, pending: input.pending, error: input.error, compact: input.compact })
        : ThreadDeliveryControl(h, {
            capability: send,
            onDeliver: none,
            onModeChange: input.noMode ? undefined : none,
            mode: input.mode,
            pending: input.pending,
            error: input.error,
            compact: input.compact,
          })
    switch (h.props.variant) {
      case 'bulk-send-and-resolve':
        return h.div.class('w-72 p-4').children(bulk({}))
      case 'bulk-send':
        return h.div.class('w-72 p-4').children(bulk({ mode: 'send' }))
      case 'bulk-queued-pending':
        return h.div.class('w-72 p-4').children(bulk({ queue: true, pending: true }))
      case 'bulk-copy':
        return h.div.class('w-72 p-4').children(
          BulkDeliveryControl(h, { capability: copy, mode: 'send', count: 4, onCopy: none }),
        )
      case 'bulk-error':
        return h.div.class('w-72 p-4').children(bulk({ error: 'Feedback could not be delivered.' }))
      case 'bulk-recovery':
        return h.div.class('w-72 p-4').children(bulk({ error: 'Sent, but comments could not be resolved.', recovery: true }))
      case 'bulk-narrow':
        return h.div.class('w-56 p-4').children(bulk({ narrow: true }))
      case 'bulk-menu-only':
        return h.div.class('w-72 p-4').children(bulk({ menuOnly: true }))
      case 'bulk-menu-only-pending':
        return h.div.class('w-72 p-4').children(bulk({ menuOnly: true, pending: true }))
      case 'thread-send':
        return h.div.class('w-72 p-4').children(thread({}))
      case 'thread-send-resolve-mode':
        return h.div.class('w-72 p-4').children(thread({ mode: 'send-and-resolve' }))
      case 'thread-pending':
        return h.div.class('w-72 p-4').children(thread({ pending: true }))
      case 'thread-copy':
        return h.div.class('w-72 p-4').children(thread({ copy: true }))
      case 'thread-error':
        return h.div.class('w-72 p-4').children(thread({ error: 'Feedback could not be delivered.' }))
      case 'thread-compact':
        return h.div.class('@container w-72 p-4').children(thread({ compact: true }))
      case 'thread-compact-narrow':
        return h.div.class('@container w-[12rem] p-4').children(thread({ compact: true }))
      case 'thread-no-mode-menu':
        return h.div.class('w-72 p-4').children(thread({ noMode: true }))
    }
  },
})
