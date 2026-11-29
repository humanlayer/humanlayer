import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import { Input } from './input.ui'

// Input with the `ph-no-capture` class, so PostHog autocapture skips it: `SensitiveInput(h, { type, class }).attr('id', ...)`.
export const SensitiveInput = <Msg>(
  h: Html.H<Msg>,
  input: { readonly type?: string | undefined; readonly class?: string | undefined } = {},
) => Input(h, { type: input.type, class: cn('ph-no-capture', input.class) })
