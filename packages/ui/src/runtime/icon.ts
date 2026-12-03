import type { Html } from '@effect/ui/html'
import type { IconNode } from 'lucide'

import { cn } from '../lib/utils'

// lucide's file names put a hyphen before a number: Minimize2 is minimize-2, Heading1 is heading-1.
const kebab = (name: string) =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([a-zA-Z])([0-9])/g, '$1-$2')
    .toLowerCase()

// A lucide icon with the markup lucide-react renders: `Icon(h, 'Zap', Zap, { class: 'h-3 w-3' })`, with `Zap` from 'lucide' and the name as lucide-react exports it.
export const Icon = <Msg>(
  h: Html.H<Msg>,
  name: string,
  node: IconNode,
  options?: {
    readonly class?: string | undefined
    readonly size?: number | string | undefined
    readonly strokeWidth?: number | string | undefined
    readonly color?: string | undefined
  },
) =>
  h.svg
    .attrs({
      xmlns: 'http://www.w3.org/2000/svg',
      width: String(options?.size ?? 24),
      height: String(options?.size ?? 24),
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: options?.color ?? 'currentColor',
      'stroke-width': String(options?.strokeWidth ?? 2),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    })
    .class(cn('lucide', `lucide-${kebab(name)}`, options?.class))
    .children(
      ...node.map(([tag, attrs], index) =>
        // SAFETY: lucide's node tags are SVG shape tags (path, circle, rect, line, polyline, polygon, ellipse), all on `h`.
        (h[tag as 'path'] as Html.SvgElement<Msg>)
          .key(String(index))
          .attrs(Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== 'key').map(([key, value]) => [key, String(value)]))),
      ),
    )
