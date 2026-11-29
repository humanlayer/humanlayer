import { UiSchema } from '@effect/ui'
import { Html, HtmlServer } from '@effect/ui/html'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { RegisteredRouter } from '@tanstack/react-router'
import { Effect, Schema } from 'effect'
import { beforeEach, expect, it, vi } from 'vitest'

import { RouterBridge } from '@/effect-ui/bridge-keys'

import {
	applyRailReveal,
	clearRailOpenRequest,
	clearRailReveal,
	CommentDeepLinkRouteApplier,
	copyCommentThreadLink,
	initialCommentDeepLinkState,
	requestRailOpen,
} from './useCommentDeepLink.ui'

const reveal = { rootId: 'root-1', replyId: null, visibility: 'open' } as const

it('stores a rail reveal with a monotonic identity and asks the rail to open', () => {
	const first = applyRailReveal(initialCommentDeepLinkState, reveal)
	expect(first.railReveal).toEqual({ ...reveal, nonce: 1 })
	expect(first.railOpenRequested).toBe(true)
	const second = applyRailReveal(clearRailReveal(first), reveal)
	expect(second.railReveal?.nonce).toBe(2)
	expect(clearRailReveal(second).railReveal).toBeNull()
})

it('clears and sets the rail open request on its own', () => {
	const requested = requestRailOpen(initialCommentDeepLinkState)
	expect(requested.railOpenRequested).toBe(true)
	expect(clearRailOpenRequest(requested).railOpenRequested).toBe(false)
	expect(requested.railReveal).toBeNull()
})

const stageRouter = (search: Record<string, unknown>) => {
	const buildLocation = vi.fn((options: { search: (previous: Record<string, unknown>) => unknown }) => ({
		href: `/sessions/s1?${JSON.stringify(options.search({ tab: 'artifacts' }))}`,
	}))
	const router = { state: { location: { pathname: '/', search } }, buildLocation }
	// SAFETY: the code under test reads only `state.location.search` and calls `buildLocation`, which the stand-in has.
	stageBridge(RouterBridge, router as unknown as RegisteredRouter)
	return buildLocation
}

beforeEach(() => {
	stageRouter({})
})

it('builds the link from the current route plus the artifact and comment, and copies it', async () => {
	const buildLocation = stageRouter({})
	const writeText = vi.fn(() => Promise.resolve())
	vi.stubGlobal('navigator', { clipboard: { writeText } })
	await Effect.runPromise(copyCommentThreadLink({ artifactId: 'a1', displayMode: 'fullscreen', rootId: 'c1' }))
	expect(buildLocation).toHaveBeenCalledOnce()
	expect(writeText).toHaveBeenCalledOnce()
	const copied = String((writeText.mock.calls[0] as unknown[])[0])
	expect(copied).toContain('"artifactId":"a1"')
	expect(copied).toContain('"comment":"c1"')
	expect(copied).toContain('"fullscreen":true')
	vi.unstubAllGlobals()
})

const Message = UiSchema.TaggedEnum({ Noted: {} })

const Parent = Html.component({
	name: 'CommentDeepLinkRouteApplierParent',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { Noted: ($) => $.model },
	view: (h) =>
		h.div.children(
			CommentDeepLinkRouteApplier(h, {
				props: {
					artifactId: 'a1',
					consumeEnabled: true,
					ready: true,
					viewMode: 'rendered',
					threads: [],
					resolvedThreads: [],
				},
				onEmit: {
					RequestedViewMode: () => Message.Noted(),
					RequestedOpenCommentRail: () => Message.Noted(),
					RequestedRailReveal: () => Message.Noted(),
					RequestedRailOpen: () => Message.Noted(),
					RequestedCancelPendingRestoration: () => Message.Noted(),
					RequestedRevealInDocument: () => Message.Noted(),
				},
			}),
		),
})

it('draws no markup of its own', async () => {
	stageRouter({ artifactId: 'a1', comment: 'c1' })
	const { html } = await Effect.runPromise(HtmlServer.renderToHtml(Parent, {}))
	expect(html).toContain('<div>')
	expect(html).not.toContain('<span')
})
