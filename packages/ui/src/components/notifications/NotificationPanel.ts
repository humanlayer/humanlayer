import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

export const NotificationPanel = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly count: number
    readonly activeRowId: string | undefined
    readonly children: C
  },
) =>
  h.div
    .class('flex max-h-[min(36rem,70vh)] flex-col font-mono')
    .children(
      h.div
        .class('flex items-center gap-2 bg-accent/5 px-3 py-2')
        .children(
          h.span.class('text-[10px] font-semibold uppercase tracking-[0.15em]').children('Notifications'),
          h.span.class('text-[10px] text-muted-foreground tabular-nums').children(String(input.count)),
        ),
      h.div
        .attrs({
          role: 'listbox',
          'aria-label': 'Notifications',
          'aria-activedescendant': input.activeRowId,
          tabindex: '0',
        })
        .class('min-h-0 flex-1 overflow-y-auto py-1 outline-none')
        .children(input.children),
      h.div
        .class('flex items-center gap-3 bg-accent/5 px-3 py-2 text-xs text-muted-foreground')
        .children(
          h.span.children('j/k Move'),
          h.span.children('↵ Open'),
          h.span.children('e Dismiss'),
          h.span.children('esc Close'),
        ),
    )

export const NotificationEmptyState = <Msg>(h: Html.H<Msg>) =>
  h.p.class('px-3 py-6 text-center text-xs text-muted-foreground').children('Nothing is waiting on you.')
