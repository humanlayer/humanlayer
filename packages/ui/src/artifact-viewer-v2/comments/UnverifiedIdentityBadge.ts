import type { Html } from '@effect/ui/html'

const BADGE_CLASS =
  'inline-flex items-center border border-[var(--terminal-warning)]/50 bg-[var(--terminal-warning)]/10 px-1.5 py-0.5 text-[9px] text-[var(--terminal-warning)]'
const TITLE = 'This identity has not been verified'

// A button when `onInspect` is given (the message a click sends), a span otherwise.
export const UnverifiedIdentityBadge = <Msg>(h: Html.H<Msg>, input: { readonly onInspect?: NoInfer<Msg> | undefined } = {}) =>
  input.onInspect === undefined
    ? h.span.attr('title', TITLE).class(BADGE_CLASS).children('Unverified')
    : h.button
        .attrs({ type: 'button', title: TITLE })
        .class(BADGE_CLASS, 'hover:bg-[var(--terminal-warning)]/15')
        .on('click', input.onInspect)
        .children('Unverified')
