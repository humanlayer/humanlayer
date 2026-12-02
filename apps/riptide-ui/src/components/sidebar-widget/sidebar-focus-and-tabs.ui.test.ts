import { Html, HtmlServer } from '@effect/ui/html'
import { Tabs, TabsContent, TabsRoot } from '@humanlayer/ui/components/tabs.ui'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { SidebarArtifactFocusSurface } from './SidebarArtifactFocusSurface.ui'
import type { SidebarNavItem } from './SidebarWidgetTabsNav.ui'
import { SidebarWidgetTabsNav, sidebarWidgetTabEntries } from './SidebarWidgetTabsNav.ui'

const items: SidebarNavItem<'git' | 'artifacts' | 'diffs' | 'hidden'>[] = [
	{ value: 'git', label: 'GitHub', attention: { kind: 'failing', count: 3 } },
	{ value: 'artifacts', label: 'Artifacts', attention: { kind: 'warning' } },
	{ value: 'diffs', label: 'Diffs', attention: { kind: 'accent' } },
	{ value: 'hidden', label: 'Hidden', show: false },
]

const Demo = Html.component({
	name: 'SidebarTabsDemo',
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: ($) => $.set({}),
	update: ($) => $.model,
	view: (h) =>
		Tabs(h, {
			props: { value: 'git', variant: 'underline', tabs: sidebarWidgetTabEntries(items) },
			view: (tabs) =>
				TabsRoot(h, tabs).children(
					SidebarWidgetTabsNav(h, tabs, { items }),
					TabsContent(h, tabs, { value: 'git' }),
				),
		}),
})

const Surface = Html.component({
	name: 'SidebarFocusSurfaceDemo',
	props: Schema.Struct({ fullscreen: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: ($) => $.set({}),
	update: ($) => $.model,
	view: (h) => SidebarArtifactFocusSurface(h, { fullscreen: h.props.fullscreen }).children('body'),
})

const html = <C extends Parameters<typeof HtmlServer.renderToHtml>[0]>(
	component: C,
	props: Parameters<typeof HtmlServer.renderToHtml<C>>[1],
) => Effect.runPromise(HtmlServer.renderToHtml(component, props).pipe(Effect.map((result) => result.html)))

it('tabs nav: one underline trigger per visible item with its attention mark', async () => {
	const result = await html(Demo, {})
	expect(result.match(/data-slot="tabs-trigger"/g)).toHaveLength(3)
	expect(result).not.toContain('Hidden')
	expect(result).toContain('data-variant="underline"')
	expect(result).toContain('aria-label="3 failing"')
	expect(result).toContain('aria-label="needs GitHub"')
	expect(result).toContain('data-testid="sidebar-tab-dot-accent"')
	expect(result).toContain('role="img"')
})

it('focus surface: sidebar and fullscreen attributes and classes', async () => {
	const sidebar = await html(Surface, { fullscreen: false })
	expect(sidebar).toContain('data-right-pane-focus-surface="sidebar"')
	expect(sidebar).not.toContain('data-focus-area')
	expect(sidebar).toContain('tabindex="-1"')
	expect(sidebar).not.toContain('fixed inset-0')
	const fullscreen = await html(Surface, { fullscreen: true })
	expect(fullscreen).toContain('data-right-pane-focus-surface="fullscreen"')
	expect(fullscreen).toContain('data-focus-area="RIGHT_PANE"')
	expect(fullscreen).toContain('fixed inset-0 z-50 bg-background')
})
