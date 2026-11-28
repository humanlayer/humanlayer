import type { Html } from '@effect/ui/html'

import { parseAnsiToSegments } from './ansi-parser'

// The port of `<AnsiText content />`: React drew a fragment of spans, so this returns the spans for the caller's `.children(...)`.
// Call: `h.pre.children(AnsiText(h, { content }))`.
export const AnsiText = <Msg>(h: Html.H<Msg>, input: { readonly content: string }) =>
  parseAnsiToSegments(input.content).map((segment, i) => {
    const span = h.span.key(String(i))
    return (segment.style?.color ? span.style({ color: segment.style.color }) : span).children(segment.text)
  })
