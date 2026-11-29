import type { CheckRowType, PullRequestRowType } from '@humanlayer/streams/pr-status'
import { describe, expect, it } from 'vitest'

import {
	idlePrPromptDelivery,
	NOTHING_FAILING,
	prPromptDeliveryViewOf,
	requestPrPromptSend,
} from './usePrPromptDelivery.ui'

const pullRequest: PullRequestRowType = {
	id: 'humanlayer/syncopate:tray',
	number: 2489,
	title: 'Add the tray',
	url: 'https://github.com/humanlayer/syncopate/pull/2489',
	state: 'open',
	isDraft: false,
	headRef: 'tray',
	baseRef: 'main',
	headSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
	mergeable: true,
	reviewDecision: 'APPROVED',
	merge: null,
}

const check = (name: string, conclusion: CheckRowType['conclusion']): CheckRowType => ({
	id: `check_run:${name}`,
	name,
	headSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
	status: 'COMPLETED',
	conclusion,
	detailsUrl: null,
	startedAt: null,
	completedAt: null,
})

describe('requestPrPromptSend', () => {
	it('starts a send for the failing checks the selection names', () => {
		const checks = [check('typecheck', 'FAILURE'), check('lint', 'FAILURE'), check('test', 'SUCCESS')]
		const step = requestPrPromptSend(idlePrPromptDelivery, { pullRequest, checks, selection: ['lint'] })
		expect(step.progress).toEqual({ pending: true, pendingSelection: ['lint'], error: null })
		expect(step.text).toContain('lint')
		expect(step.text).not.toContain('typecheck')
	})

	it('sends every failing check for a null selection', () => {
		const checks = [check('typecheck', 'FAILURE'), check('lint', 'TIMED_OUT')]
		const step = requestPrPromptSend(idlePrPromptDelivery, { pullRequest, checks, selection: null })
		expect(step.progress.pendingSelection).toBeNull()
		expect(step.text).toContain('typecheck')
		expect(step.text).toContain('lint')
	})

	it('changes nothing while a send is pending', () => {
		const pending = { pending: true, pendingSelection: null, error: null }
		const step = requestPrPromptSend(pending, {
			pullRequest,
			checks: [check('typecheck', 'FAILURE')],
			selection: null,
		})
		expect(step).toEqual({ progress: pending, text: null })
	})

	it('reports that nothing is failing without going pending', () => {
		const step = requestPrPromptSend(idlePrPromptDelivery, {
			pullRequest,
			checks: [check('typecheck', 'SUCCESS')],
			selection: null,
		})
		expect(step).toEqual({ progress: { ...idlePrPromptDelivery, error: NOTHING_FAILING }, text: null })
	})

	it('reports that nothing is failing without a pull request', () => {
		const step = requestPrPromptSend(idlePrPromptDelivery, {
			pullRequest: null,
			checks: [check('typecheck', 'FAILURE')],
			selection: null,
		})
		expect(step.progress.error).toBe(NOTHING_FAILING)
		expect(step.text).toBeNull()
	})
})

describe('prPromptDeliveryViewOf', () => {
	it('is null without a session', () => {
		expect(prPromptDeliveryViewOf(idlePrPromptDelivery, null, 'copy')).toBeNull()
	})

	it('carries the kind and the progress', () => {
		expect(prPromptDeliveryViewOf(idlePrPromptDelivery, 's1', 'queue')).toEqual({
			kind: 'queue',
			pending: false,
			pendingSelection: undefined,
			error: null,
		})
	})
})
