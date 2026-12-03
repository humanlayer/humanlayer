import type { Html } from '@effect/ui/html'

// Final fallback when both full and lite renderers fail: raw content as plain text.
export const RawContentFallback = <Msg>(h: Html.H<Msg>, input: { readonly content: string }) =>
	h.pre.class('whitespace-pre-wrap').children(input.content)
