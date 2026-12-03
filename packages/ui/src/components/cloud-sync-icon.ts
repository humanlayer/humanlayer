import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

interface CloudSyncIconInput {
  readonly class?: string | undefined
  readonly size?: number | undefined
}

// Animated cloud sync icon: a cloud shape with rotating sync arrows underneath.
export const CloudSyncIcon = <Msg>(h: Html.H<Msg>, input: CloudSyncIconInput = {}) =>
  h.svg
    .class(cn('text-current', input.class))
    .attrs({
      width: String(input.size ?? 16),
      height: String(input.size ?? 16),
      viewBox: '0 0 24 20',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      xmlns: 'http://www.w3.org/2000/svg',
    })
    .children(
      h.path.attr('d', 'M4.2 13.1A7 7 0 1 1 15.71 6h1.79a4.5 4.5 0 0 1 2.5 8.2'),
      h.g
        .class('origin-[12px_14px] animate-cloud-sync-spin')
        .attr('stroke-width', '1.5')
        .children(
          h.path.attr('d', 'M8 12 A4.5 4.5 0 0 1 16 12'),
          h.path.attr('d', 'M16 9.5v2.5h-2.5'),
          h.path.attr('d', 'M16 16 A4.5 4.5 0 0 1 8 16'),
          h.path.attr('d', 'M8 18.5v-2.5h2.5'),
        ),
    )

// Animated cloud download icon: a cloud with an arrow that gently bobs up and down.
export const CloudDownloadSyncIcon = <Msg>(h: Html.H<Msg>, input: CloudSyncIconInput = {}) =>
  h.svg
    .class(cn('text-current', input.class))
    .attrs({
      width: String(input.size ?? 16),
      height: String(input.size ?? 16),
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      xmlns: 'http://www.w3.org/2000/svg',
    })
    .children(
      h.path.attr('d', 'M4.2 15.1A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.2'),
      h.g
        .class('animate-cloud-arrow-bob')
        .children(h.path.attr('d', 'M12 13v8'), h.path.attr('d', 'm8 17 4 4 4-4')),
    )
