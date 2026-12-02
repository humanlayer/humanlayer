import type { Html } from '@effect/ui/html'
import { type TabsParts, TabsList, TabsTrigger } from '@humanlayer/ui/components/tabs.ui'

import { FailingCheckCountBadge } from '@/components/github/FailingCheckCountBadge.ui'

/**
 * What a tab trigger says about the tab while it is shut: a failing-check count, a warning dot
 * (something needs GitHub), or an accent dot (the pull request the tab now shows is new).
 */
export type SidebarNavAttention = { kind: 'failing'; count: number } | { kind: 'warning' } | { kind: 'accent' }

export type SidebarNavItem<TValue extends string> = {
	value: TValue
	label: string
	show?: boolean
	attention?: SidebarNavAttention
}

const DOT_LABELS = { warning: 'needs GitHub', accent: 'pull request opened' } as const

const AttentionMark = <Msg>(h: Html.H<Msg>, attention: SidebarNavAttention | undefined) => {
	if (!attention) {
		return null
	}
	if (attention.kind === 'failing') {
		return FailingCheckCountBadge(h, { count: attention.count })
	}
	return h.span
		.attrs({
			role: 'img',
			'aria-label': DOT_LABELS[attention.kind],
			'data-testid': `sidebar-tab-dot-${attention.kind}`,
		})
		.class(
			attention.kind === 'warning'
				? 'size-1.5 shrink-0 rounded-full bg-[var(--terminal-warning)]'
				: 'size-1.5 shrink-0 rounded-full bg-accent',
		)
}

const isVisible = <TValue extends string>(item: SidebarNavItem<TValue>) => item.show ?? true

// The `tabs` entries of the owner's props: one per visible item, in order (the kit needs every trigger up front).
export const sidebarWidgetTabEntries = <TValue extends string>(items: readonly SidebarNavItem<TValue>[]) =>
	items.filter(isVisible).map((item) => ({ value: item.value }))

// `SidebarWidgetTabsNav(h, tabs, { items })` inside a `Tabs` owner view whose props carry `tabs: sidebarWidgetTabEntries(items)`.
// The underline variant is set on the list and every trigger, as the React list's context did.
export const SidebarWidgetTabsNav = <Msg, TValue extends string>(
	h: Html.H<Msg>,
	tabs: TabsParts,
	input: { readonly items: readonly SidebarNavItem<TValue>[] },
) =>
	// Group-wide dark underbar (as on the Everything/Mine toggle); the active trigger's accent bar from the underline variant sits on top of it.
	TabsList(h, tabs, {
		variant: 'underline',
		class: "relative h-auto min-h-9 max-w-full flex-wrap justify-start gap-1 after:absolute after:inset-x-0 after:bottom-0 after:z-0 after:h-0.5 after:bg-border/60 after:content-['']",
	}).children(
		input.items.filter(isVisible).map((item) =>
			TabsTrigger(h, tabs, {
				value: item.value,
				variant: 'underline',
				class: 'relative z-10 h-9 flex-none gap-1 px-2 text-xs',
			})
				.key(item.value)
				.children(item.label, AttentionMark(h, item.attention)),
		),
	)
