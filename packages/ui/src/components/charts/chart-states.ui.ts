import type { Html } from '@effect/ui/html'

import { SyncGridAnimation } from '../sync-grid-animation.ui'

// Call: `ChartEmptyState(h, { text?, subText?, textClassName?, subtextClassName? })`; a view function that returns the builder.
export const ChartEmptyState = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly text?: string | undefined
    readonly subText?: string | undefined
    readonly textClassName?: string | undefined
    readonly subtextClassName?: string | undefined
  } = {},
) =>
  h.div
    .class('w-full space-y-4')
    .children(
      h.div
        .class('border border-dashed rounded-lg p-8 text-center text-muted-foreground')
        .children(
          h.p.class(input.textClassName ?? 'text-md').children(input.text ?? 'No data available'),
          h.p
            .class(input.subtextClassName ?? 'text-sm mt-2')
            .children(input.subText ?? 'Please try selecting a different time period'),
        ),
    )

// Call: `ChartLoadingState(h, { text?, class? })`.
export const ChartLoadingState = <Msg>(
  h: Html.H<Msg>,
  input: { readonly text?: string | undefined; readonly class?: string | undefined } = {},
) =>
  h.div
    .class('w-full space-y-4')
    .children(
      h.div
        .class(
          'border border-dashed rounded-lg p-8 text-center text-muted-foreground flex flex-col items-center justify-center gap-4',
        )
        .children(
          SyncGridAnimation(h, { size: 'sm', variant: 'snake', class: 'text-accent' }),
          h.div.class(input.class).children(input.text ?? 'Crunching numbers...'),
        ),
    )
