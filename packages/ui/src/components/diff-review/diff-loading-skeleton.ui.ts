import type { Html } from '@effect/ui/html'

import type { DiffStyle } from '../diff-style-provider.ui'

const widths = [38, 64, 52, 73, 46, 61, 32, 55]

const rowMarker = (changed: boolean, addition: boolean) => {
  if (!changed) {
    return ''
  }
  return addition ? '+' : '−'
}

// Decorative code rows, using the same success/error tokens as Pierre diffs.
export const DiffLoadingSkeleton = <Msg>(h: Html.H<Msg>, input: { readonly diffStyle: DiffStyle }) => {
  const sides = input.diffStyle === 'split' ? (['deletion', 'addition'] as const) : (['unified'] as const)
  return h.div
    .class('w-full min-w-0 bg-background py-2')
    .attrs({ role: 'status', 'data-testid': 'diff-loading-skeleton' })
    .children(
      h.span.class('sr-only').children('Loading patch…'),
      h.div
        .class('flex motion-safe:animate-pulse')
        .attrs({ 'aria-hidden': 'true' })
        .children(
          sides.map((side) =>
            h.div
              .key(side)
              .class('min-w-0 flex-1 border-border not-first:border-l')
              .children(
                widths.map((width, index) => {
                  const changed = index >= 2 && index <= 5
                  const addition = side === 'addition' || (side === 'unified' && index >= 4)
                  const color = changed
                    ? `var(--terminal-${addition ? 'success' : 'error'})`
                    : 'var(--terminal-fg)'
                  return h.div
                    .key(String(index))
                    .class('flex h-[22px] items-center gap-3 pr-4')
                    .style({
                      color,
                      backgroundColor: changed && `color-mix(in srgb, ${color} 10%, transparent)`,
                    })
                    .children(
                      h.div
                        .class('flex h-full w-12 shrink-0 items-center justify-end border-r border-border/40 pr-2')
                        .children(h.span.class('h-2 w-3 rounded-sm bg-current opacity-15')),
                      h.span.class('w-2 shrink-0 font-mono text-xs opacity-60').children(rowMarker(changed, addition)),
                      h.span
                        .class('h-2 rounded-sm bg-current opacity-25')
                        .style({ width: `${width}%`, marginLeft: index > 1 && index < 6 ? '12px' : '0px' }),
                    )
                }),
              ),
          ),
        ),
    )
}
