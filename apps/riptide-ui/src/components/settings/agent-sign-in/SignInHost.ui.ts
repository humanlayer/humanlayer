import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { cn } from '@humanlayer/ui/lib/utils'

export type SignInStatusTone = 'ready' | 'failed' | 'active' | 'idle'

export const STATUS_TONE_CLASS: Record<SignInStatusTone, string> = {
	ready: 'text-[var(--terminal-success)]',
	failed: 'text-destructive',
	active: 'text-accent',
	idle: 'text-muted-foreground',
}

// `SignInHost(h, { dimmed }).children(header, ...rows)`.
export const SignInHost = <Msg>(h: Html.H<Msg>, input: { readonly dimmed?: boolean | undefined } = {}) =>
	h.section.class(cn('grid gap-0.5', input.dimmed === true && 'opacity-60'))

// `trailing` draws the right-hand div itself, for a child (a popover) that must sit inside it: it gets that div's builder and returns the node that replaces it.
export const SignInHostHeader = <
	Msg,
	C extends View.Children<Msg> = readonly [],
	T extends View.Children<Msg> = readonly [],
>(
	h: Html.H<Msg>,
	input: {
		readonly name: string
		readonly shortId: string | null
		readonly online: boolean
		readonly isThisComputer?: boolean | undefined
		readonly children?: C | undefined
		readonly trailing?: ((parent: ReturnType<Html.H<Msg>['div']['class']>) => T) | undefined
	},
) => {
	const trailingParent = h.div.class('ml-auto flex items-center gap-3 text-xs text-muted-foreground')
	const isThisComputer = input.isThisComputer === true
	return h.div
		.class(
			cn(
				'flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm',
				isThisComputer ? 'bg-accent/15' : 'bg-foreground/[0.07]',
			),
		)
		.children(
			h.span.class(
				cn(
					'size-1.5 shrink-0 rounded-full',
					input.online ? 'bg-[var(--terminal-success)]' : 'bg-muted-foreground',
				),
			),
			h.span.class('font-medium text-foreground').children(input.name),
			isThisComputer
				? h.span
						.class('bg-accent/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-accent')
						.children('This computer')
				: null,
			input.shortId ? h.span.class('font-mono text-xs text-muted-foreground').children(input.shortId) : null,
			input.trailing === undefined ? trailingParent.children(input.children) : input.trailing(trailingParent),
		)
}

export const SignInAgentRow = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: { readonly name: string; readonly children: C },
) =>
	h.div
		.class(
			'grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 bg-foreground/[0.035] px-4 py-3 text-sm',
		)
		.children(h.span.class('pt-px font-medium text-foreground').children(input.name), input.children)

export const SignInRowStatus = <Msg, C extends View.Children<Msg> = readonly []>(
	h: Html.H<Msg>,
	input: { readonly label: string; readonly tone: SignInStatusTone; readonly children?: C | undefined },
) =>
	h.div
		.class('min-w-0 space-y-1 text-xs text-muted-foreground')
		.children(
			h.p.class(cn('text-[10px] uppercase tracking-wider', STATUS_TONE_CLASS[input.tone])).children(input.label),
			input.children,
		)

// The caller chains the buttons: `SignInRowActions(h).children(...)`.
export const SignInRowActions = <Msg>(h: Html.H<Msg>) => h.div.class('flex items-center justify-end gap-2')

export const SignInRowDetail = <Msg>(h: Html.H<Msg>) =>
	h.div.class('col-span-2 col-start-2 min-w-0 space-y-2 text-sm text-muted-foreground')
