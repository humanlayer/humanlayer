import { HtmlFiles, HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import {
	AddButton,
	AddButtonEvents,
	AddButtonMessage,
	ContextMeter,
	ContextMeterEvents,
	ContextMeterMessage,
} from './ComposerControls.ui'

const multiplayer = { active: true, detail: '2 teammates can prompt · 42m left', disabled: false }
const props = { canAttach: true, disabled: false, canAddIssue: false, multiplayer }

it('opens the options menu from the + button, and a multiplayer pick closes it and asks for sharing', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(AddButton, props)
			expect(s.model.open).toBe(false)
			s.send(AddButtonMessage.ClickedAdd())
			expect(s.model.open).toBe(true)
			s.send(AddButtonMessage.PickedMultiplayerItem()).emitted(AddButtonEvents.RequestedMultiplayer())
			expect(s.model.open).toBe(false)
		}).pipe(Effect.scoped),
	))

it('opens the file picker, and tells the page which files were chosen', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(AddButton, { ...props, multiplayer: undefined })
			// With no menu, the + button picks files itself.
			s.send(AddButtonMessage.ClickedAdd()).expectExact(HtmlFiles.Pick)
			const files = [new File(['png'], 'shot.png', { type: 'image/png' })]
			s.resolve(HtmlFiles.Pick, { opened: true, files }).emitted(AddButtonEvents.RequestedAddFiles({ files }))
		}).pipe(Effect.scoped),
	))

it('ignores a picker the user dismissed', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(AddButton, { ...props, multiplayer: undefined })
			s.send(AddButtonMessage.ClickedAdd()).resolve(HtmlFiles.Pick, { opened: true, files: [] })
		}).pipe(Effect.scoped),
	))

it('labels the button by what it offers', async () => {
	const html = (value: typeof props) =>
		Effect.runPromise(HtmlServer.renderToHtml(AddButton, value).pipe(Effect.map((result) => result.html)))
	expect(await html(props)).toContain('aria-label="Open composer options"')
	expect(await html({ ...props, multiplayer: undefined as never, canAddIssue: true })).toContain(
		'aria-label="Add files or an issue"',
	)
	expect(await html({ ...props, multiplayer: undefined as never })).toContain('aria-label="Add files"')
})

it('draws nothing without usage, and the pill with the percent once the agent reports it', async () => {
	const html = (usage: { percent: number; tokens: number; limit: number } | null) =>
		Effect.runPromise(
			HtmlServer.renderToHtml(ContextMeter, { usage, running: false, disabled: false, canCompact: true }).pipe(
				Effect.map((result) => result.html),
			),
		)
	expect(await html(null)).not.toContain('pill')
	const quiet = await html({ percent: 40, tokens: 400, limit: 1000 })
	expect(quiet).toContain('class="pill quiet"')
	expect(quiet).toContain('aria-label="Context 40% used"')
	const high = await html({ percent: 85, tokens: 850, limit: 1000 })
	expect(high).toContain('class="pill"')
	expect(high).toContain('i sm caution')
})

it('asks the page to compact and closes the menu', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ContextMeter, {
				usage: { percent: 70, tokens: 700, limit: 1000 },
				running: false,
				disabled: false,
				canCompact: true,
			})
			s.send(ContextMeterMessage.ClickedPill())
			expect(s.model.open).toBe(true)
			s.send(ContextMeterMessage.PickedCompact()).emitted(ContextMeterEvents.RequestedCompact())
			expect(s.model.open).toBe(false)
		}).pipe(Effect.scoped),
	))
