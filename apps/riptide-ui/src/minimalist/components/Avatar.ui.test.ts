import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { Avatar, AvatarMessage } from './Avatar.ui'

const render = (props: Parameters<typeof HtmlServer.renderToHtml<typeof Avatar>>[1]) =>
	Effect.runPromise(HtmlServer.renderToHtml(Avatar, props).pipe(Effect.map(({ html }) => html)))

it('keeps initials under the picture, shows the picture once it loads and drops it when it fails', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(Avatar, { name: 'Ada Lovelace', src: 'https://example.com/ada.png' })
			expect(s.model).toEqual({ failed: null, loaded: null })
			s.send(AvatarMessage.LoadedImage({ src: 'https://example.com/ada.png' }))
			expect(s.model.loaded).toBe('https://example.com/ada.png')
			s.send(AvatarMessage.FailedImage({ src: 'https://example.com/ada.png' }))
			expect(s.model.failed).toBe('https://example.com/ada.png')
		}).pipe(Effect.scoped),
	))

it('draws the initials, then the picture with no referrer', async () => {
	const html = await render({ name: 'Ada Lovelace', src: 'https://example.com/ada.png', size: 32 })
	expect(html).toContain('class="avatar"')
	expect(html).toContain('width:32px')
	expect(html).toContain('font-size:13px')
	expect(html).toContain('aria-hidden="true"')
	expect(html).toContain('>AL<img')
	expect(html).toContain('referrerpolicy="no-referrer"')
})

it('draws no picture without a source', async () => {
	expect(await render({ name: 'Ada Lovelace' })).not.toContain('<img')
})
