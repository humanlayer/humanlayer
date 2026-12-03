import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

export const Input = <Msg>(
  h: Html.H<Msg>,
  input: { readonly type?: string | undefined; readonly class?: string | undefined } = {},
) =>
  h.input
    .attrs({
      type: input.type,
      'data-slot': 'input',
      spellcheck: 'false',
      autocomplete: 'off',
      autocorrect: 'off',
      autocapitalize: 'off',
      'data-form-type': 'other',
      'data-lpignore': 'true',
      'data-1p-ignore': 'true',
    })
    .class(
      cn(
        'file:text-accent placeholder:text-muted-foreground selection:bg-[var(--terminal-selection)] selection:text-foreground bg-background border-border flex h-9 w-full min-w-0 rounded-none border font-mono text-foreground px-3 py-1 text-base transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
        'aria-invalid:outline-destructive aria-invalid:border-destructive',
        input.class,
      ),
    )
