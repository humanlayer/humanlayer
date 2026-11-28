import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../effect-ui/opaque'
import type { DiffStyle } from './diff-style-provider'

const DiffStyleProviderMessage = UiSchema.TaggedEnum({
  RequestedDiffStyle: { diffStyle: opaque<DiffStyle>() },
})

export const DiffStyleProviderEvents = UiSchema.TaggedEnum({
  RequestedDiffStyle: { diffStyle: opaque<DiffStyle>() },
})

export const DiffStyleProviderProps = Schema.Struct({ diffStyle: opaque<DiffStyle>() })

// The port of `DiffStyleProvider`: the caller owns the style (controlled), so this holds no state of its own.
// Draw it as `DiffStyleProvider(h, { props: { diffStyle }, onEmit: { RequestedDiffStyle: ({ diffStyle }) => ... }, view: () => children })`.
// A reader lists `reads: { diffStyle: { owner: DiffStyleProvider, optional: true } }` and uses `diffStyleOf(h.reads.diffStyle)`;
// it changes the style with `$.send(DiffStyleProvider, DiffStyleProviderMessage.RequestedDiffStyle({ diffStyle }))`, which is dropped without a provider, as `useDiffStyle`'s default setter was a no-op.
export const DiffStyleProvider = Html.component({
  name: 'UiDiffStyleProvider',
  props: DiffStyleProviderProps,
  model: Schema.Null,
  message: DiffStyleProviderMessage,
  events: DiffStyleProviderEvents,
  shares: {
    value: ({ props }) => ({ diffStyle: props.diffStyle }),
    receives: ['RequestedDiffStyle'],
  },
}).make({
  init: ($) => $.set(null),
  update: ($, { diffStyle }) => $.emit(DiffStyleProviderEvents.RequestedDiffStyle({ diffStyle })),
})

// `useDiffStyle().diffStyle`: 'unified' outside a provider.
export const diffStyleOf = (shared: { readonly diffStyle: DiffStyle } | undefined): DiffStyle =>
  shared?.diffStyle ?? 'unified'
