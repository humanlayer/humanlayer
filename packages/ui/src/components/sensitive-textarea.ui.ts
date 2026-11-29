import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import { Textarea } from './textarea.ui'

// Textarea with the `ph-no-capture` class, so PostHog autocapture skips it: `SensitiveTextarea(h, { class }).attr('rows', '3')`.
export const SensitiveTextarea = <Msg>(h: Html.H<Msg>, input: { readonly class?: string | undefined } = {}) =>
  Textarea(h, { class: cn('ph-no-capture', input.class) })
