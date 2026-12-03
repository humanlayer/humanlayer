import type { Html } from '@effect/ui/html'

// Draw the label with the caller's chain: `CommandToken(h).children('/clear')`.
export const CommandToken = <Msg>(h: Html.H<Msg>) =>
  h.code.class(
    'px-2 py-0.5 rounded-md font-mono text-xs bg-[var(--terminal-code-bg)] text-[var(--terminal-accent)] border border-[var(--terminal-border)] tracking-tight shadow-sm mr-1 align-middle wrap-anywhere box-decoration-clone',
  )
