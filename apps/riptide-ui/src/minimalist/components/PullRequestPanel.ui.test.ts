import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { PullRequestDetail } from './PullRequestPanel.ui'

const pullRequest = {
	number: 42,
	url: 'https://github.com/acme/app/pull/42',
	title: 'Add the thing',
	state: 'open',
	isDraft: false,
	baseRef: 'main',
	headRef: 'feature',
	reviewDecision: null,
	changesRequestedReviews: [],
	merge: null,
	headSha: 'abc',
}

// SAFETY: the detail reads only these fields of a branch and its pull request.
const props = {
	taskId: 'task',
	sessionId: null,
	branch: { repoFullName: 'acme/app', branch: 'feature', pullRequest } as never,
	pullRequest: pullRequest as never,
}

it('links out to the pull request and offers to copy its link beside it', async () => {
	const html = await Effect.runPromise(
		HtmlServer.renderToHtml(PullRequestDetail, props).pipe(Effect.map((result) => result.html)),
	)
	expect(html).toContain('href="https://github.com/acme/app/pull/42"')
	expect(html).toContain('acme/app #42')
	expect(html).toContain('aria-label="Copy pull request link"')
	expect(html).toContain('Add the thing')
})

it('starts with nothing running', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(PullRequestDetail, props)
			expect(s.model.action.pending).toBe(false)
			expect(s.model.agent.pending).toBe(false)
		}).pipe(Effect.scoped),
	))
