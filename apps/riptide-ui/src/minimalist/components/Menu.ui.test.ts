import { UiSchema } from '@effect/ui'
import { Html, HtmlServer } from '@effect/ui/html'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { HoldMenu, Menu, MenuEvents, MenuItem, MenuLabel, MenuSeparator } from './Menu.ui'

const HostMessage = UiSchema.TaggedEnum({ RequestedCloseMenu: {}, ClickedPick: { id: Schema.String } })
const HostEvents = UiSchema.TaggedEnum({ Closed: {}, Picked: { id: Schema.String } })

const Host = Html.component({
	name: 'MenuHost',
	props: Schema.Struct({ open: Schema.Boolean }),
	model: Schema.Struct({}),
	message: HostMessage,
	events: HostEvents,
}).make({
	init: () => ({}),
	update: {
		RequestedCloseMenu: ($) => $.emit(HostEvents.Closed()),
		ClickedPick: ($, { id }) => $.emit(HostEvents.Picked({ id })),
	},
	view: (h) =>
		h.div.children(
			h.button.attrs({ id: 'trigger', type: 'button' }).children('Open'),
			Menu(h, {
				props: { anchorId: 'trigger', open: h.props.open, placement: 'above-end', width: 220 },
				onEmit: { RequestedClose: () => HostMessage.RequestedCloseMenu() },
				slots: {
					body: [
						MenuLabel(h).children('Mode'),
						MenuItem(h, {
							label: 'Local',
							detail: 'On this host',
							checked: true,
							kbd: '⇧⌘L',
							onSelect: HostMessage.ClickedPick({ id: 'local' }),
						}),
						MenuSeparator(h),
						MenuItem(h, {
							label: 'Cloud',
							disabled: true,
							onSelect: HostMessage.ClickedPick({ id: 'cloud' }),
						}),
					],
				},
			}),
		),
})

const render = (open: boolean) =>
	Effect.runPromise(HtmlServer.renderToHtml(Host, { open }).pipe(Effect.map(({ html }) => html)))

it('draws nothing while closed', async () => {
	expect(await render(false)).not.toContain('class="pop"')
})

it('draws the dialog with the rows the React menu drew', async () => {
	const html = await render(true)
	expect(html).toContain('class="pop"')
	expect(html).toContain('aria-label="Options"')
	expect(html).toContain('<div class="lbl">Mode</div>')
	expect(html).toContain(
		'<button type="button" class="mi"><div class="lines"><div>Local</div><div class="d">On this host</div></div><span class="sp"></span><span class="kbd">⇧⌘L</span><span class="check">✓</span></button>',
	)
	expect(html).toContain('<div class="sep"></div>')
	expect(html).toMatch(
		/<button[^>]*aria-disabled="true"[^>]*disabled[^>]*class="mi"|<button[^>]*class="mi"[^>]*disabled/,
	)
})

it('hands its anchor and placement to one mount, which reports a dismissal as a close request', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(
				Menu,
				{ anchorId: 'trigger', open: true, placement: 'above-end', width: 220 },
				{ slots: (h) => ({ body: [MenuItem(h, { label: 'Local', onSelect: undefined })] }) },
			)
			s.expectMount(HoldMenu({ anchorId: 'trigger', placement: 'above-end', width: 220 }))
				.mounted(HoldMenu, undefined)
				.emitted(MenuEvents.RequestedClose())
		}).pipe(Effect.scoped),
	))

it('starts no mount while closed', () =>
	Effect.runPromise(HtmlScene.make(Menu, { anchorId: 'trigger', open: false }).pipe(Effect.scoped)))

it('sends the row message on a click', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(Host, { open: true })
			s.click(HtmlLocator.role('button', { name: /Local/ })).emitted(HostEvents.Picked({ id: 'local' }))
		}).pipe(Effect.scoped),
	))
