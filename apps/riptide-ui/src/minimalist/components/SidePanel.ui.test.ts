import { Story } from '@effect/ui/testing'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Effect, type Scope } from 'effect'
import { beforeAll, expect, it, vi } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'

import { SidePanel, SidePanelEvents, SidePanelMessage } from './SidePanel.ui'

// The `UiProvider` the panel reads is built from its default, which asks the window about its width.
beforeAll(() => vi.stubGlobal('matchMedia', () => ({ matches: false })))

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

// SAFETY: the panel reads only these columns of a task, and a task with no workspace has no diff to review.
const task = { id: 'task', workspace_id: null, workspace_state: null } as Task

const props = { task, preferred: null, requested: null, sessionId: 'session', artifacts: [] as TaskArtifact[] }

it('subscribes to the pull request and the system colour, and shows no Review while it is not open', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(SidePanel, props)
			expect(s.subscriptions).toEqual(['task-pull-request:"task"', 'system-dark'])
			expect(s.model.reviewOpened).toBe(false)
		}),
	))

it('starts on the tab a request names, and a pick answers the request it was made under', () =>
	run(
		Effect.gen(function* () {
			const requested = { tab: 'artifact:a1' as const }
			const s = yield* Story.make(SidePanel, { ...props, requested })
			expect(s.model.chosen).toBe('artifact:a1')
			expect(s.model.seen).toBe(requested)
			s.send(SidePanelMessage.ClickedTab({ tab: 'pr' }))
			expect(s.model.chosen).toBe('pr')
		}),
	))

it('widens and narrows, and asks its parent to close', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(SidePanel, props)
			s.send(SidePanelMessage.ClickedWiden())
			expect(s.model.wide).toBe(true)
			s.send(SidePanelMessage.ClickedWiden())
			expect(s.model.wide).toBe(false)
			s.send(SidePanelMessage.ClickedClose()).emitted(SidePanelEvents.RequestedClose())
		}),
	))
