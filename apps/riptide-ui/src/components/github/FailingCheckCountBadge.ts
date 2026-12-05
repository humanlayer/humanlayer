import type { Html } from '@effect/ui/html'

/** The failing-check count next to a label. Absent at zero, so a clean run shows nothing: the caller gets null. */
export const FailingCheckCountBadge = <Msg>(h: Html.H<Msg>, input: { readonly count: number }) =>
	input.count > 0
		? h.span
				.class('shrink-0 font-mono text-[10px] text-[var(--terminal-error)]')
				.attr('aria-label', `${input.count} failing`)
				.children(String(input.count))
		: null
