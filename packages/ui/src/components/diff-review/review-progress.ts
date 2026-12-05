import type { Html } from '@effect/ui/html'

export interface ReviewProgressProps {
  reviewed: number
  total: number
  className?: string
}

export interface ReviewProgressInput extends Omit<ReviewProgressProps, 'className'> {
  readonly class?: string | undefined
}

export const ReviewProgress = <Msg>(h: Html.H<Msg>, input: ReviewProgressInput) => {
  const progress = input.total === 0 ? 0 : Math.min(100, Math.round((input.reviewed / input.total) * 100))

  return h.div
    .class(input.class)
    .attrs({ 'aria-label': `${input.reviewed} of ${input.total} changed lines reviewed` })
    .children(
      h.span
        .class('block h-2 w-full overflow-hidden bg-muted ring-1 ring-border')
        .attrs({ 'aria-hidden': 'true' })
        .children(
          h.span.class('block h-full bg-[var(--terminal-success)] transition-[width]').style({ width: `${progress}%` }),
        ),
    )
}
