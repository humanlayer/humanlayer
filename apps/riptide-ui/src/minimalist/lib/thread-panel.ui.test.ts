import { describe, expect, it } from 'vitest'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import type { EventRow } from '@/minimalist/lib/transcript'

import {
	initialThreadPanel,
	openThreadPanel,
	syncThreadPanel,
	threadPanelOf,
	toggleThreadPanel,
} from './thread-panel.ui'

const doc = (id: string, last_updated_at: number) =>
	({ id, file_name: `${id}.md`, last_updated_at }) as unknown as TaskArtifact

const task = { id: 'task', workspace_id: null, workspace_state: null } as Parameters<typeof syncThreadPanel>[1]['task']
const noRoute = { search: {}, again: null }
const base = { artifacts: [doc('plan', 1)], task, panelOpen: false }

describe('syncThreadPanel', () => {
	it('asks for the document a link names once, and again when the link is opened again', () => {
		const route = { search: { artifactId: 'plan', commentId: 'c1' }, again: null }
		const linked = syncThreadPanel(initialThreadPanel(10, false), { ...base, route })
		expect(linked.request).toEqual({ tab: 'artifact:plan', comment: 'c1' })
		const dismissed = { ...linked, dismissed: true }
		expect(syncThreadPanel(dismissed, { ...base, route })).toBe(dismissed)
		const again = syncThreadPanel(dismissed, { ...base, route: { ...route, again: 5 } })
		expect(again).toMatchObject({ dismissed: false, seenAgain: 5 })
	})

	it('treats a closed panel as dismissed for this visit', () => {
		const open = initialThreadPanel(10, true)
		expect(syncThreadPanel(open, { ...base, panelOpen: true, route: noRoute })).toBe(open)
		expect(syncThreadPanel(open, { ...base, panelOpen: false, route: noRoute })).toMatchObject({
			wasOpen: false,
			dismissed: true,
		})
	})
})

describe('threadPanelOf', () => {
	it('shows itself for a document written after the thread opened, until dismissed', () => {
		const input = { ...base, artifacts: [doc('new', 30)], events: [] as EventRow[], route: noRoute }
		const state = initialThreadPanel(10, false)
		expect(threadPanelOf(state, input)).toMatchObject({ show: true, preferred: 'artifact:new' })
		expect(threadPanelOf({ ...state, dismissed: true }, input).show).toBe(false)
		expect(threadPanelOf(state, { ...input, task: null }).show).toBe(false)
	})

	it('opens on a requested tab', () => {
		const input = { ...base, events: [] as EventRow[], route: noRoute }
		const state = openThreadPanel(initialThreadPanel(10, false), 'pr')
		expect(threadPanelOf(state, input)).toMatchObject({ show: true, request: { tab: 'pr' } })
	})
})

describe('toggleThreadPanel', () => {
	const state = initialThreadPanel(10, false)

	it('toggles an open panel or a hidden one, and dismisses one that opened itself', () => {
		expect(toggleThreadPanel(state, { panelOpen: true, show: true })).toEqual({ state, togglePanel: true })
		expect(toggleThreadPanel(state, { panelOpen: false, show: false })).toEqual({ state, togglePanel: true })
		expect(toggleThreadPanel(state, { panelOpen: false, show: true })).toEqual({
			state: { ...state, dismissed: true },
			togglePanel: false,
		})
	})
})
