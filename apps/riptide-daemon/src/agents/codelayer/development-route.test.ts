import type { HostModelCatalog } from '@humanlayer/schemas/zod/model-catalog'
import { expect, it, vi } from 'vitest'

import { createTestSession } from '../../../test/helpers/session-fixtures'
import { developmentRoute } from './development-route'

const env = {
	BUILD_TYPE: 'local',
	HUMANLAYER_ADAPTIVE_DEVELOPMENT: '1',
	HUMANLAYER_LOCAL_ROUTING_PROJECT_ID: 'project',
	HUMANLAYER_LOCAL_ROUTING_ORGANIZATION_ID: 'org',
}
const session = createTestSession({
	organization_id: 'org',
	task_id: 'task',
	coding_agent: 'codelayer',
	provider: 'codex',
	model: 'gpt-6.2-sol',
	effort: 'medium',
	permissions_mode: 'default',
	labels: [{ name: 'rpi:implementation', title: 'implementation' }],
})
const task = {
	name: 'Task',
	id: 'task',
	project_id: 'project',
	organization_id: 'org',
	resource_owner_user_id: session.created_by,
	is_draft: false,
	archived: false,
	automatic_delivery: null,
}
const catalog: HostModelCatalog = {
	probedAt: 1,
	anthropic: { status: 'unavailable', reason: 'test', models: [] },
	codex: {
		status: 'ok',
		models: ['gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.1-terra'].map((value) => ({
			value,
			provider: 'codex',
			label: value,
			hidden: false,
			isDefault: false,
			supportsFastMode: false,
			supportsAutoMode: false,
			effortLevels: ['medium', 'high', 'xhigh'],
		})),
	},
}
const key = async () => 'test-key'
it.each([
	['simple', 'gpt-6-luna', 'high'],
	['routine', 'gpt-6.1-terra', 'medium'],
	['mechanical', 'gpt-6.1-terra', 'medium'],
	['complex', 'gpt-6.2-sol', 'high'],
	['unknown', 'gpt-6.2-sol', 'medium'],
] as const)('routes %s', async (choice, model, effort) => {
	expect(await developmentRoute(session, task, catalog, key, async () => choice, env)).toMatchObject({
		model,
		effort,
	})
})
it('preserves explicit settings, host scope and non-implementation sessions', async () => {
	const classify = vi.fn(async () => 'simple' as const)
	for (const override of [
		{ effort: 'max' },
		{ provider: 'anthropic' },
		{ model: 'gpt-6.3-astra' },
		{ labels: [] },
		{ created_by: 'other' },
		{ fast_mode: true },
	]) {
		expect(await developmentRoute({ ...session, ...override }, task, catalog, key, classify, env)).toBeUndefined()
	}
	for (const settings of [
		{},
		{ ...env, BUILD_TYPE: 'prod' },
		{ ...env, CODELAYER_CODEX_BASE_URL: 'https://invalid.example' },
		{ ...env, HUMANLAYER_LOCAL_ROUTING_PROJECT_ID: 'other' },
	]) {
		expect(await developmentRoute(session, task, catalog, key, classify, settings)).toBeUndefined()
	}
	expect(classify).not.toHaveBeenCalled()
})
it('does not guess on timeout, oversized prompt or missing models', async () => {
	const classify = vi.fn(async () => {
		throw new Error('timeout')
	})
	expect(await developmentRoute(session, task, catalog, key, classify, env)).toMatchObject({ reason: 'configured' })
	expect(
		await developmentRoute({ ...session, prompt: '🙂'.repeat(2100) }, task, catalog, key, classify, env),
	).toMatchObject({ reason: 'configured' })
	expect(await developmentRoute(session, task, undefined, key, classify, env)).toBeUndefined()
	expect(classify).toHaveBeenCalledOnce()
})
it('requires task grant, restricted permissions, pinned Qwen model and secret before external routing', async () => {
	const grant = { ...env, HUMANLAYER_OPENROUTER_MODEL: 'qwen/test', HUMANLAYER_OPENROUTER_TASK_ID: 'task' }
	const read = vi.fn(key)
	const classify = async () => 'mechanical' as const
	for (const override of [
		{ HUMANLAYER_OPENROUTER_TASK_ID: 'other' },
		{ HUMANLAYER_OPENROUTER_MODEL: 'openrouter/auto' },
	]) {
		expect(await developmentRoute(session, task, catalog, read, classify, { ...grant, ...override })).toMatchObject(
			{ model: 'gpt-6.1-terra' },
		)
	}
	expect(
		await developmentRoute({ ...session, permissions_mode: 'bypass' }, task, catalog, read, classify, grant),
	).toMatchObject({ model: 'gpt-6.1-terra' })
	expect(read).not.toHaveBeenCalled()
	expect(await developmentRoute(session, task, catalog, async () => undefined, classify, grant)).toMatchObject({
		model: 'gpt-6.1-terra',
	})
	expect(await developmentRoute(session, task, catalog, read, classify, grant)).toMatchObject({
		model: 'qwen/test',
		effort: null,
	})
})
it('selects Sol xhigh for managed repair, preserving the review budget', async () => {
	const delivery = {
		version: 1,
		authorizedBy: session.created_by,
		authorizedAt: 0,
		mode: 'merge',
		hostId: session.host_id,
		sourceSessionId: crypto.randomUUID(),
		targets: [{ repository: 'owner/test', branch: 'work', base: 'main', directory: '/test' }],
		policyAcknowledgement: 'approved',
		phase: 'repair',
		passes: 2,
		recoveryAttempts: 0,
		managedSessionId: session.id,
		managedAt: 0,
		deliverySessionIds: [session.id],
		workRevision: 'rev',
		heads: [],
		reviews: [],
		attention: null,
		lease: null,
	} as const
	const classify = vi.fn(async () => 'simple' as const)
	const scope = {
		...task,
		automatic_delivery: {
			...delivery,
			targets: [...delivery.targets],
			deliverySessionIds: [session.id],
			heads: [],
			reviews: [],
		},
	}
	expect(await developmentRoute(session, scope, catalog, key, classify, env)).toMatchObject({
		model: 'gpt-6.2-sol',
		effort: 'xhigh',
	})
	await expect(developmentRoute(session, scope, undefined, key, classify, env)).rejects.toThrow('xhigh')
	expect(classify).not.toHaveBeenCalled()
	expect(delivery.passes).toBe(2)
})

it('continues failed verification on Sol xhigh without reclassifying a resume prompt', async () => {
	const classify = vi.fn(async () => 'mechanical' as const)
	expect(await developmentRoute(session, task, catalog, key, classify, env, 'escalated')).toMatchObject({
		model: 'gpt-6.2-sol',
		effort: 'xhigh',
	})
	expect(await developmentRoute(session, task, catalog, key, classify, env, 'resume')).toMatchObject({
		reason: 'configured',
	})
	expect(classify).not.toHaveBeenCalled()
})

it('routes inherited effort and keeps explicitly high effort without downgrading', async () => {
	const classify = vi.fn(async () => 'simple' as const)
	expect(await developmentRoute({ ...session, effort: null }, task, catalog, key, classify, env)).toMatchObject({
		model: 'gpt-6-luna',
		effort: 'high',
	})
	expect(await developmentRoute({ ...session, effort: 'high' }, task, catalog, key, classify, env)).toMatchObject({
		model: 'gpt-6.2-sol',
		effort: 'high',
	})
	expect(classify).toHaveBeenCalledOnce()
})
