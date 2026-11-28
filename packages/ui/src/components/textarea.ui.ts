import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

export const Textarea = <Msg>(h: Html.H<Msg>, input: { readonly class?: string | undefined } = {}) =>
  h.textarea
    .attrs({
      'data-slot': 'textarea',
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
        'border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-16 w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 md:text-base',
        input.class,
      ),
    )
