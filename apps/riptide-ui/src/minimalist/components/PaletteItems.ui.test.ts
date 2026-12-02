import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import { expect, it } from 'vitest'

import type { RecentArtifact, TaskRow } from '@/minimalist/lib/data.ui'
import { UiStateMessage } from '@/minimalist/lib/ui-state.ui'

import {
	actionResultsOf,
	appActionsOf,
	documentResultsOf,
	type PaletteRead,
	type PaletteUi,
	taskResultsOf,
} from './PaletteItems.ui'

const task = (id: string, name: string): Task =>
	// SAFETY: a fixture: the palette reads only these columns.
	({ id, name }) as Task

const row = (id: string, name: string, projectName: string): TaskRow => ({
	task: task(id, name),
	sessions: [],
	latest: null,
	attention: 'idle',
	lastActivity: 0,
	projectName,
})

const session: Session =
	// SAFETY: a fixture: the palette reads only these columns.
	{
		id: 'session-1',
		task_id: 'task-1',
		status: 'ready_for_input',
		archived: false,
		coding_agent: 'claude',
		provider: 'anthropic',
		model: 'opus',
		effort: null,
		fast_mode: false,
		permissions_mode: 'default',
		working_directory: '/home/me/app',
		context_window_tokens: null,
	} as Session

const artifact = (id: string, taskId: string, fileName: string) =>
	// SAFETY: a fixture: the palette reads only these columns.
	({ id, task_id: taskId, file_name: fileName, last_updated_at: null }) as RecentArtifact

const read: PaletteRead = {
	recent: [row('task-1', 'Fix the flaky test', 'app'), row('task-2', 'Write the docs', 'docs')],
	artifacts: [artifact('a1', 'task-1', 'plan.md'), artifact('a2', 'task-2', 'outline.md')],
	task: task('task-1', 'Fix the flaky test'),
	sessions: [session],
	session,
	openTaskId: 'task-1',
	editor: 'code',
	canSendPrompt: true,
	canManageSession: false,
	hostRow: null,
	hostOffline: false,
}

const nothingOnScreen: PaletteRead = { ...read, task: null, sessions: [], session: null, openTaskId: undefined }

const ui: PaletteUi = { theme: 'system', attentionView: false, panelOpen: false }

const ids = (items: ReadonlyArray<{ readonly id: string }>) => items.map((item) => item.id)

it('lists tasks by name, numbered for ⌘1–9', () => {
	const all = taskResultsOf(read, '')
	expect(all.map((item) => [item.id, item.label, item.kbd, item.detail])).toEqual([
		['task-1', 'Fix the flaky test', '⌘1', 'app'],
		['task-2', 'Write the docs', '⌘2', 'docs'],
	])
	expect(ids(taskResultsOf(read, '  DOCS '))).toEqual(['task-2'])
	expect(taskResultsOf(read, 'missing')).toEqual([])
})

it('offers this task’s documents before you type, and any document while searching', () => {
	const idle = documentResultsOf(read, '', ui)
	expect(idle.map((item) => [item.id, item.label])).toEqual([['artifact-a1', 'plan.md']])
	expect(idle[0]?.detail).toMatch(/^Updated /)
	expect(ids(documentResultsOf(read, 'outline', ui))).toEqual(['artifact-a2'])
	expect(documentResultsOf(read, 'outline', ui)[0]?.detail).toBe('Write the docs')
	// A task's name finds its documents.
	expect(ids(documentResultsOf(read, 'docs', ui))).toEqual(['artifact-a2'])
})

it('opens the side panel first when it is closed, and only then', () => {
	expect(documentResultsOf(read, '', ui)[0]?.run.ui).toEqual([UiStateMessage.ToggledPanel()])
	expect(documentResultsOf(read, '', { ...ui, panelOpen: true })[0]?.run.ui).toEqual([])
})

it('lists the idle actions before you type, and the task and session ones first', () => {
	expect(ids(actionResultsOf(nothingOnScreen, '', ui))).toEqual(['new', 'settings', 'prs', 'toggle-minimalist'])
	expect(ids(actionResultsOf(read, '', ui))).toEqual([
		'new-session',
		'archive-task',
		'fork',
		'copy-link',
		'new',
		'settings',
		'prs',
		'toggle-minimalist',
	])
})

it('searches every action by its label', () => {
	expect(ids(actionResultsOf(read, 'compact', ui))).toEqual(['compact'])
	expect(ids(actionResultsOf(read, 'unread', ui))).toEqual(['mark-unread'])
	expect(ids(actionResultsOf(nothingOnScreen, 'appearance', ui))).toEqual(['light', 'dark'])
})

it('offers compact and fork only to whoever may prompt, and hand-off and settings only to the owner', () => {
	const viewer = { ...read, canSendPrompt: false }
	expect(ids(actionResultsOf(viewer, 'compact', ui))).toEqual([])
	expect(ids(actionResultsOf(viewer, 'fork', ui))).toEqual([])
	expect(ids(actionResultsOf(viewer, 'permissions', ui))).toEqual([])
	expect(ids(actionResultsOf(viewer, 'switch model', ui))).toEqual([])
	const owner = { ...read, canManageSession: true }
	expect(ids(actionResultsOf(owner, 'permissions', ui)).every((id) => id.startsWith('permissions-'))).toBe(true)
	expect(ids(actionResultsOf(owner, 'permissions', ui)).length).toBeGreaterThan(0)
	expect(ids(actionResultsOf(owner, 'switch model', ui)).every((id) => id.startsWith('model-'))).toBe(true)
})

it('words the attention action by the current view, and leaves the current appearance out', () => {
	expect(appActionsOf(ui).find((item) => item.id === 'attention')?.label).toBe('Show what needs you')
	expect(appActionsOf({ ...ui, attentionView: true }).find((item) => item.id === 'attention')?.label).toBe(
		'Show all tasks',
	)
	const appearances = (theme: PaletteUi['theme']) =>
		ids(appActionsOf({ ...ui, theme })).filter((id) => ['system', 'light', 'dark'].includes(id))
	expect(appearances('dark')).toEqual(['system', 'light'])
	expect(appearances('system')).toEqual(['light', 'dark'])
})

it('asks the UiProvider for the sidebar, the attention view and the appearance', () => {
	const byId = new Map(appActionsOf(ui).map((item) => [item.id, item]))
	expect(byId.get('sidebar')?.run.ui).toEqual([UiStateMessage.ToggledSidebar()])
	expect(byId.get('attention')?.run.ui).toEqual([UiStateMessage.ToggledAttentionView()])
	expect(byId.get('dark')?.run.ui).toEqual([UiStateMessage.PickedTheme({ theme: 'dark' })])
	expect(byId.get('new')?.run.ui).toEqual([])
})
