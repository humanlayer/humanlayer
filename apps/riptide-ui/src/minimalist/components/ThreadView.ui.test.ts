import { Component } from '@effect/ui'
import { HtmlScene } from '@effect/ui/html/testing'
import { Story } from '@effect/ui/testing'
import { Locator } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { beforeAll, expect, it } from 'vitest'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { taskPermissionsOf } from '@/hooks/useTaskPermissions.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { ReleasePreviewsOnLeave } from '@/minimalist/lib/use-attachments.ui'
import { StickToBottom } from '@/minimalist/lib/use-stick-to-bottom.ui'

import { RefuseSend, RestoreDraft, StoreDraft, SubmitMessage, ThreadView, ThreadViewMessage } from './ThreadView.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

beforeAll(() => {
	// The scene gives `UiProvider` its default value first, and its `init` reads the window width.
	Object.defineProperty(globalThis, 'matchMedia', { value: () => ({ matches: false }), configurable: true })
})

const session = {
	id: 'session-1',
	task_id: null,
	status: 'ready_for_input',
	coding_agent: 'claude',
	host_id: 'host-1',
	created_by: 'user-1',
	resource_owner_user_id: 'user-1',
	working_directory: '/work',
	title: 'A session',
	summary: null,
	multiplayer_prompting_user_ids: null,
	multiplayer_prompting_started_at: null,
	multiplayer_prompting_expires_at: null,
}

const sessionRead = () =>
	// SAFETY: the test row carries the columns the thread reads.
	({ ...noLiveQueryRead(), data: [session], isReady: true }) as never

const props = { sessionId: 'session-1' }

const ui = {
	sidebarOpen: true,
	taskSidebarOpen: true,
	attentionView: false,
	panelOpen: false,
	searchOpen: false,
	theme: 'system' as const,
	toast: null,
}

it('says the session does not exist once the rows arrived and hold none', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ThreadView, props)
			s.send(ThreadViewMessage.ChangedSession({ read: { ...noLiveQueryRead(), isReady: true } }))
			s.send(ThreadViewMessage.ChangedEvents({ read: { ...noLiveQueryRead(), isReady: true } }))
			expect(s.model.thread.session).toBeNull()
			expect(s.model.thread.isReady).toBe(true)
		}),
	))

it('keeps typing in the draft and stores it', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ThreadView, props)
			s.send(ThreadViewMessage.UpdatedDraft({ value: 'hello' })).expectExact(StoreDraft)
			expect(s.model.draft).toBe('hello')
			expect(s.model.pendingDraftWrites).toBe(1)
			s.resolve(StoreDraft, ThreadViewMessage.StoredDraft())
			expect(s.model.pendingDraftWrites).toBe(0)
			s.send(ThreadViewMessage.ChangedDraft({ text: 'from another window' }))
			expect(s.model.draft).toBe('from another window')
		}),
	))

it('sends the draft, showing it at once and clearing the composer', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ThreadView, props)
			s.send(ThreadViewMessage.ChangedSession({ read: sessionRead() }))
			s.send(ThreadViewMessage.UpdatedDraft({ value: 'ship it' }))
			s.resolve(StoreDraft, ThreadViewMessage.StoredDraft())
			s.send(ThreadViewMessage.RequestedSubmit()).expectExact(StoreDraft, SubmitMessage)
			expect(s.model.sending).toBe(true)
			expect(s.model.draft).toBe('')
			expect(s.model.outgoing).toEqual({ text: 'ship it', after: 0 })
			s.resolve(StoreDraft, ThreadViewMessage.StoredDraft())
			s.resolve(SubmitMessage, ThreadViewMessage.SucceededSubmit({ denied: false }))
			expect(s.model.sending).toBe(false)
		}),
	))

it('puts the text back and says so when the send fails', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ThreadView, props)
			s.send(ThreadViewMessage.ChangedSession({ read: sessionRead() }))
			s.send(ThreadViewMessage.UpdatedDraft({ value: 'ship it' }))
			s.resolve(StoreDraft, ThreadViewMessage.StoredDraft())
			s.send(ThreadViewMessage.RequestedSubmit()).expectExact(StoreDraft, SubmitMessage)
			s.resolve(StoreDraft, ThreadViewMessage.StoredDraft())
			s.resolve(SubmitMessage, ThreadViewMessage.FailedSubmit({ before: 'ship it', restoreDraft: true }))
				.expectExact(RestoreDraft)
				.sent(
					UiProvider,
					UiStateMessage.ShowedToast({ text: 'Could not send. Your message is still in the composer.' }),
				)
			expect(s.model.draft).toBe('ship it')
			expect(s.model.outgoing).toBeNull()
			s.resolve(RestoreDraft, Component.noop)
		}),
	))

it('refuses a shared send with nothing to send', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ThreadView, props)
			s.send(ThreadViewMessage.ChangedSession({ read: sessionRead() }))
			s.send(
				ThreadViewMessage.RequestedSendShared({ text: '   ', interrupt: false, settle: () => undefined }),
			).expectExact(RefuseSend)
			s.resolve(RefuseSend, Component.noop)
		}),
	))

it('draws the boot mark, then the missing-session page once the rows arrived', () =>
	run(
		Effect.gen(function* () {
			const story = yield* Story.make(ThreadView, props)
			const waiting = (yield* HtmlScene.make(ThreadView, props)).given(story.model, {}, [[UiProvider, ui]])
			waiting.expect(Locator.text("This session doesn't exist")).toBeAbsent()
			story.send(ThreadViewMessage.ChangedSession({ read: { ...noLiveQueryRead(), isReady: true } }))
			story.send(ThreadViewMessage.ChangedEvents({ read: { ...noLiveQueryRead(), isReady: true } }))
			const missing = (yield* HtmlScene.make(ThreadView, props)).given(story.model, {}, [[UiProvider, ui]])
			missing.expect(Locator.text("This session doesn't exist")).toExist()
		}),
	))

it('draws the thread of a session its creator can prompt: titlebar, scroll area and dock', () =>
	run(
		Effect.gen(function* () {
			const story = yield* Story.make(ThreadView, props)
			story.send(ThreadViewMessage.ChangedSession({ read: sessionRead() }))
			story.send(
				ThreadViewMessage.ChangedAccess({
					access: {
						userId: 'user-1',
						permissions: taskPermissionsOf(undefined, 'user-1', undefined, undefined),
					},
				}),
			)
			story.send(ThreadViewMessage.ChangedEvents({ read: { ...noLiveQueryRead(), data: [], isReady: true } }))
			const scene = (yield* HtmlScene.make(ThreadView, props)).given(story.model, {}, [[UiProvider, ui]])
			scene.expectMount(StickToBottom({ contentKey: '0:0:0:false', jumps: 0 }))
			scene.expectMount(ReleasePreviewsOnLeave({ urls: [] }))
			scene.expect(Locator.text('A session')).toExist()
		}),
	))
