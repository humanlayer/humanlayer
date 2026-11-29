import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Effect, type Scope } from 'effect'
import { afterEach, beforeEach, expect, it } from 'vitest'

import type { Thread } from '@/minimalist/lib/artifact-comments'

import {
	ClearCommentDraft,
	CommentBox,
	CommentBoxEvents,
	CommentBoxMessage,
	ReopenThread,
	ReplyToThread,
	ResolvedThreads,
	ResolvedThreadsMessage,
	ResolveThread,
	SendThread,
	StoreCommentDraft,
	storeCommentDraft,
	ThreadCard,
	ThreadCardMessage,
} from './DocThread.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const render = <C extends Parameters<typeof HtmlServer.renderToHtml>[0]>(
	component: C,
	props: Parameters<typeof HtmlServer.renderToHtml<C>>[1],
) => Effect.runPromise(HtmlServer.renderToHtml(component, props).pipe(Effect.map((result) => result.html)))

const key = 'comment:edit:comment'
const stored = () => JSON.parse(sessionStorage.getItem(key) ?? 'null') as string | null

beforeEach(() => sessionStorage.clear())
afterEach(() => sessionStorage.clear())

const comment = (id: string, text: string, replyTo: string | null = null): ArtifactComment =>
	// SAFETY: a fixture: the port reads only these columns.
	({
		id,
		content_text: text,
		created_at: 1_700_000_000_000n,
		created_by_agent: false,
		created_by_user_id: 'user-1',
		anonymous_guest_name: null,
		reply_to_comment_id: replyTo,
	}) as ArtifactComment

const thread = (): Thread => ({
	root: comment('root', 'Why this?'),
	replies: [comment('reply', 'Because.', 'root')],
	block: 0,
	quote: 'the quoted words',
	span: null,
})

const doc = {
	task: { id: 'task-1', resource_owner_user_id: 'user-1' },
	artifactId: 'artifact-1',
	fileName: 'plan.md',
	sessionId: 'session-1',
}

const boxProps = { placeholder: 'Comment', action: 'Save', draftKey: key }

it('keeps what you type as a draft and starts the next box from it', () =>
	run(
		Effect.gen(function* () {
			const first = yield* Story.make(CommentBox, boxProps)
			first.send(CommentBoxMessage.UpdatedText({ text: 'Half a thought' })).expectExact(StoreCommentDraft)
			first.resolve(StoreCommentDraft, Component.noop)
			storeCommentDraft(key, 'Half a thought', '')
			expect(stored()).toBe('Half a thought')
			const second = yield* Story.make(CommentBox, boxProps)
			expect(second.model.text).toBe('Half a thought')
		}),
	))

it('stores nothing for an edit that matches the comment, and starts an edit from the comment', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(CommentBox, { ...boxProps, initial: 'Saved text' })
			expect(s.model.text).toBe('Saved text')
			storeCommentDraft(key, 'Saved text, edited', 'Saved text')
			expect(stored()).toBe('Saved text, edited')
			storeCommentDraft(key, 'Saved text', 'Saved text')
			expect(stored()).toBeNull()
		}),
	))

it('asks to close on Escape, keeping the draft, and throws it away on Discard', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(CommentBox, boxProps)
			s.send(CommentBoxMessage.PressedEscape()).emitted(CommentBoxEvents.RequestedClose())
			s.send(CommentBoxMessage.ClickedDiscard())
				.expectExact(ClearCommentDraft)
				.emitted(CommentBoxEvents.RequestedClose())
			s.resolve(ClearCommentDraft, Component.noop)
		}),
	))

it('asks the owner to save the trimmed text, and nothing for a blank box', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(CommentBox, boxProps)
			s.send(CommentBoxMessage.RequestedSave())
			s.send(CommentBoxMessage.UpdatedText({ text: '  Try once  ' })).expectExact(StoreCommentDraft)
			s.resolve(StoreCommentDraft, Component.noop)
			s.send(CommentBoxMessage.RequestedSave()).emitted(CommentBoxEvents.RequestedSave({ text: 'Try once' }))
			expect(s.model.text).toBe('  Try once  ')
		}),
	))

it('draws Cancel until the text changes, then Discard', async () => {
	const fresh = await render(CommentBox, { ...boxProps, initial: 'Saved text' })
	expect(fresh).toContain('Cancel')
	expect(fresh).not.toContain('Discard')
	storeCommentDraft(key, 'Saved text, edited', 'Saved text')
	const edited = await render(CommentBox, { ...boxProps, initial: 'Saved text' })
	expect(edited).toContain('Discard')
	expect(edited).toContain('title="Close and throw away what you wrote"')
	expect(edited).toContain('⌘⏎')
})

it('draws a thread with its quote, comments, Reply and Resolve', async () => {
	const html = await render(ThreadCard, { thread: thread(), doc })
	expect(html).toContain('class="athread"')
	expect(html).toContain('class="aquote"')
	expect(html).toContain('the quoted words')
	expect(html.match(/class="acomment"/g)).toHaveLength(2)
	expect(html).toContain('Why this?')
	expect(html).toContain('Because.')
	expect(html).toContain('Reply')
	expect(html).toContain('Resolve')
	expect(html).not.toContain('acompose')
})

it('marks the thread you were sent to', async () => {
	const html = await render(ThreadCard, { thread: thread(), doc, focus: { comment: 'root' } })
	expect(html).toContain('class="athread on"')
})

it('opens the reply box again when a reply was left as a draft', async () => {
	sessionStorage.setItem('comment:reply:root', JSON.stringify('Not sent'))
	const html = await render(ThreadCard, { thread: thread(), doc })
	expect(html).toContain('acompose')
	expect(html).toContain('Not sent')
})

it('resolves, replies and sends through Commands, and closes the reply box once it saved', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ThreadCard, { thread: thread(), doc })
			s.send(ThreadCardMessage.ClickedReply())
			expect(s.model.replying).toBe('opened')
			s.send(ThreadCardMessage.ClickedResolve()).expectExact(ResolveThread)
			s.resolve(ResolveThread, Component.noop)
			s.send(ThreadCardMessage.RequestedSaveReply({ text: 'Thanks' })).expectExact(ReplyToThread)
			// A save that failed leaves the box open with its text.
			s.resolve(ReplyToThread, Component.noop)
			expect(s.model.replying).toBe('opened')
			s.send(ThreadCardMessage.SettledReply()).expectExact(ClearCommentDraft)
			s.resolve(ClearCommentDraft, Component.noop)
			expect(s.model.replying).toBeNull()
		}),
	))

it('sends the thread to the agent, once, until it settles', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(ThreadCard, { thread: thread(), doc })
			s.send(ThreadCardMessage.RequestedSendThread()).expectExact(SendThread)
			expect(s.model.sending).toBe(true)
			s.resolve(SendThread, ThreadCardMessage.SettledSend())
			expect(s.model.sending).toBe(false)
		}),
	))

it('folds resolved threads until you open them, and reopens one through a Command', async () => {
	const closed = await render(ResolvedThreads, { threads: [thread()], doc })
	expect(closed).toContain('1 resolved thread')
	expect(closed).toContain('aria-expanded="false"')
	expect(closed).not.toContain('athread done')
	await run(
		Effect.gen(function* () {
			const s = yield* Story.make(ResolvedThreads, { threads: [thread()], doc })
			s.send(ResolvedThreadsMessage.ClickedToggle())
			expect(s.model.open).toBe(true)
			s.send(ResolvedThreadsMessage.ClickedReopen({ rootId: 'root' })).expectExact(ReopenThread)
			s.resolve(ReopenThread, Component.noop)
		}),
	)
})
