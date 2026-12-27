import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { describe, it } from '@effect/vitest'
import { approvals } from '@humanlayer/db/tables/approvals'
import { artifacts } from '@humanlayer/db/tables/artifacts'
import { conversationEvents } from '@humanlayer/db/tables/conversation-events'
import { onlineHosts } from '@humanlayer/db/tables/online-hosts'
import { organizationSettings } from '@humanlayer/db/tables/organization-settings'
import { organizations } from '@humanlayer/db/tables/organizations'
import { projects } from '@humanlayer/db/tables/projects'
import { sessionRepositories } from '@humanlayer/db/tables/session-repositories'
import { sessions } from '@humanlayer/db/tables/sessions'
import { slackIntegrations } from '@humanlayer/db/tables/slack-integrations'
import { slackNotificationAutomations } from '@humanlayer/db/tables/slack-notification-automations'
import { slackNotificationThreads } from '@humanlayer/db/tables/slack-notification-threads'
import { tasks } from '@humanlayer/db/tables/tasks'
import { workspaceRepositoryStatusForUserForHost } from '@humanlayer/db/tables/workspace-repository-status-for-user-for-host'
import { workspaces } from '@humanlayer/db/tables/workspaces'
import type { DeliveryAction } from '@humanlayer/riptide-api-contract/daemon/delivery'
import { describeBoardTask } from '@humanlayer/schemas/task-board'
import {
	decodeDelivery,
	DELIVERY_CHECKOUT_BLOCKER,
	DELIVERY_DIAGNOSIS_LABEL,
	DELIVERY_DIAGNOSIS_MODEL,
	type DeliveryAlertReceipt,
	type DeliveryAlertRoutesInputSchema,
	type AutomaticDelivery,
	type DeliveryCommit,
	type DeliveryHead,
	type DeliveryReview,
} from '@humanlayer/schemas/zod/automatic-delivery'
import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { Effect, Fiber, Layer } from 'effect'
import { uuidv7 } from 'uuidv7'
import { afterAll, beforeAll, expect, vi } from 'vitest'
import type { z } from 'zod/v4'

import {
	acceptDeliveryReview,
	claimTaskDelivery,
	completeTaskDelivery,
	lockDeliveryTask,
} from '../../src/db/automatic-delivery'
import {
	finishSlackBlockerDispatch,
	reserveDeliveryBlockerAlerts,
	validateSlackBlockerDispatch,
} from '../../src/db/delivery-blocker-alerts'
import { guardTaskDeliveryMutation } from '../../src/db/guard-delivery-mutation'
import { SlackService } from '../../src/effects/services/slack/slack.service'
import { continueSessionV2Procedure } from '../../src/orpc/api/sessions/v2/continue'
import {
	acknowledgeDeliveryBlockerProcedure,
	configureDeliveryAlertsProcedure,
	submitPostMergeReviewProcedure,
	decideManualMergeProcedure,
} from '../../src/orpc/api/tasks/delivery'
import { upsertArtifactProcedure } from '../../src/orpc/daemon/artifacts/upsert'
import {
	claimDeliveryProcedure,
	completeDeliveryProcedure,
	validateDeliveryProcedure,
} from '../../src/orpc/daemon/delivery'
import { shutdownEffectProcedure } from '../../src/orpc/daemon/hosts/shutdown.effect'
import { createMockApiAuth, createMockApiContext, createMockDaemonAuth, createMockDaemonContext } from '../mocks'
import {
	bindProcedureToRuntime,
	createRuntimeWithTestPostgresLayer,
	fakeSlackLayer,
} from '../utils/effect-procedure-test-runtime'
import { requireExternalTestServices } from '../utils/external-test-services'
import { createTestDb } from '../utils/test-db'

await requireExternalTestServices()
const exec = promisify(execFile)

describe('Persisted automatic delivery', () => {
	let db: PostgresJsDatabase
	let cleanup: () => Promise<void>
	let organizationId: string
	const hostId = uuidv7()
	const target = { repository: 'test/delivery', branch: 'feature', base: 'main', directory: '/tmp/delivery' }
	const head = { ...target, number: 12, sha: 'a'.repeat(40), merged: false }
	const prHandoff = [
		'### Next steps',
		'To create a PR, use the button below, or create a new session with the following command:',
		'```\n/rpi:describe-pr\n```',
	].join('\n\n')
	beforeAll(async () => {
		const testDb = await createTestDb('automatic_delivery')
		db = testDb.db
		cleanup = testDb.cleanup
		const [org] = await db
			.insert(organizations)
			.values({ name: 'Delivery test', workos_organization_id: uuidv7() })
			.returning()
		organizationId = org!.id
	}, 30000)
	afterAll(async () => cleanup?.())

	async function fixture(mode: AutomaticDelivery['mode'] = 'merge', assignedHost = hostId, workspace = target) {
		const [task] = await db
			.insert(tasks)
			.values({
				organization_id: organizationId,
				name: 'Deliver',
				created_by: 'owner',
				resource_owner_user_id: 'owner',
			})
			.returning()
		const [source] = await db
			.insert(sessions)
			.values({
				organization_id: organizationId,
				task_id: task!.id,
				created_by: 'owner',
				resource_owner_user_id: 'owner',
				host_id: assignedHost,
				working_directory: workspace.directory,
				status: 'ready_for_input',
				coding_agent: 'claude',
				provider: 'anthropic',
				model: 'opus',
			})
			.returning()
		await db.insert(sessionRepositories).values({
			organization_id: organizationId,
			task_id: task!.id,
			session_id: source!.id,
			host_id: assignedHost,
			local_path: workspace.directory,
			repo_full_name: workspace.repository,
			branch: workspace.branch,
		})
		const delivery: AutomaticDelivery = {
			version: 1,
			authorizedBy: 'owner',
			authorizedAt: Date.now(),
			mode,
			hostId: assignedHost,
			sourceSessionId: source!.id,
			targets: [workspace],
			policyAcknowledgement: 'Repository permits this task',
			phase: 'implementation',
			passes: 0,
			recoveryAttempts: 0,
			managedSessionId: null,
			managedAt: Date.now(),
			deliverySessionIds: [],
			workRevision: '',
			heads: [],
			reviews: [],
			attention: null,
			lease: null,
		}
		await db.update(tasks).set({ automatic_delivery: delivery }).where(eq(tasks.id, task!.id))
		const taskId = task!.id
		const report = (content: string, role: 'assistant' | 'user' = 'assistant', createdAt = Date.now()) =>
			db.insert(conversationEvents).values({
				organization_id: organizationId,
				task_id: taskId,
				session_id: source!.id,
				resource_owner_user_id: 'owner',
				event_type: 'message',
				role,
				content,
				created_at: BigInt(createdAt),
			})
		await report(prHandoff, 'assistant', Date.now() - 10_000)
		const locked = <A>(
			fn: (tx: Parameters<typeof claimTaskDelivery>[0], row: typeof tasks.$inferSelect) => Promise<A>,
		) => db.transaction(async (tx) => fn(tx, (await lockDeliveryTask(tx, taskId, organizationId))!))
		const claim = (supportsObservation = false, supportsGithubCheckRetry = false, supportsMergedRecovery = false) =>
			locked((tx, row) =>
				claimTaskDelivery(tx, row, supportsObservation, supportsMergedRecovery, supportsGithubCheckRetry),
			)
		const state = async () => {
			const [row] = await db.select().from(tasks).where(eq(tasks.id, taskId))
			return decodeDelivery(row!.automatic_delivery)!
		}
		const idle = async () => {
			const current = await state()
			if (current.managedSessionId)
				await db
					.update(sessions)
					.set({ status: 'ready_for_input' })
					.where(eq(sessions.id, current.managedSessionId))
		}
		const complete = (leaseId: string, heads: DeliveryHead[] = [head], error: string | null = null) =>
			locked((tx, row) => completeTaskDelivery(tx, row, leaseId, heads, error))
		const reachReview = async () => {
			await claim()
			await idle()
			const action = await claim()
			expect(action?.kind).toBe('inspect')
			await complete(action!.leaseId)
			return state()
		}
		const review = async (patch: Partial<DeliveryReview> = {}) => {
			const current = await state()
			await db.update(sessions).set({ status: 'running' }).where(eq(sessions.id, current.managedSessionId!))
			return locked((tx, row) =>
				acceptDeliveryReview(tx, row, {
					sessionId: current.managedSessionId!,
					source: 'local-qa',
					verdict: 'clean',
					automaticMergeAllowed: true,
					humanCheckpointsSatisfied: true,
					heads: current.heads,
					findings: [],
					evidence: 'Independent complete-diff QA and tests at exact head',
					...patch,
				}),
			)
		}
		return { taskId, report, source: source!, locked, claim, state, idle, complete, reachReview, review }
	}

	async function continueOutline(f: Awaited<ReturnType<typeof fixture>>, workspace = target) {
		const owner = 'owner'
		const repository = {
			remoteUrl: 'https://github.com/test/delivery.git',
			repositoryIdentity: 'github.com/test/delivery',
			defaultBranch: workspace.base,
			branch: workspace.branch,
			default: true as const,
			autoPushBranch: false,
			copyGlobs: [],
		}
		const [project] = await db
			.insert(projects)
			.values({
				name: 'Outline delivery project',
				organization_id: organizationId,
				created_by: owner,
				resource_owner_user_id: owner,
				delivery_mode: 'merge',
				repositories: [repository],
			})
			.returning()
		const [projectWorkspace] = await db
			.insert(workspaces)
			.values({
				name: 'Outline delivery workspace',
				organization_id: organizationId,
				project_id: project!.id,
				created_by: owner,
				resource_owner_user_id: owner,
				repositories: [repository],
			})
			.returning()
		await db.insert(workspaceRepositoryStatusForUserForHost).values({
			organization_id: organizationId,
			project_id: project!.id,
			workspace_id: projectWorkspace!.id,
			user_id: owner,
			host_id: f.source.host_id!,
			repository_identity: repository.repositoryIdentity,
			repository_remote_url: repository.remoteUrl,
			status: 'done',
			repo_available: true,
			materialization: { kind: 'worktree', branch: workspace.branch, path: workspace.directory },
		})
		await db
			.update(tasks)
			.set({
				project_id: project!.id,
				workspace_id: projectWorkspace!.id,
				workflow_type: 'outline_only',
				automatic_delivery: null,
				auto_advance_implementation_to_pr: true,
				delivery_snapshot: { mode: 'merge', authorizedBy: owner, authorizedAt: Date.now() },
			})
			.where(eq(tasks.id, f.taskId))
		await db
			.update(sessions)
			.set({
				status: 'ready_for_input',
				labels: [{ name: 'rpi:structure', title: 'structure' }],
			})
			.where(eq(sessions.id, f.source.id))
		await db.insert(conversationEvents).values({
			organization_id: organizationId,
			task_id: f.taskId,
			session_id: f.source.id,
			resource_owner_user_id: owner,
			event_type: 'message',
			role: 'user',
			user_id: owner,
			content: 'Outline the accepted task.',
			created_at: BigInt(Date.now() - 1000),
		})
		const runtime = createRuntimeWithTestPostgresLayer(db)
		const procedure = bindProcedureToRuntime(continueSessionV2Procedure, runtime)
		const context = createMockApiContext({
			auth: createMockApiAuth({ organizationId, userId: owner }),
			services: { db, dbReadReplica: db, effectRuntime: runtime },
		})
		const resume = () =>
			call(
				procedure,
				{
					sessionId: f.source.id,
					intent: 'send',
					text: 'Continue through implementation and the PR.',
				},
				{ context },
			)
		expect(await resume()).toMatchObject({ kind: 'continued' })
		const [source] = await db.select().from(sessions).where(eq(sessions.id, f.source.id))
		expect(source).toMatchObject({ status: 'resuming', labels: [{ name: 'rpi:structure', title: 'structure' }] })
		await db.insert(conversationEvents).values({
			organization_id: organizationId,
			task_id: f.taskId,
			session_id: f.source.id,
			resource_owner_user_id: owner,
			event_type: 'message',
			role: 'user',
			content: 'Continue through implementation and the PR.',
			created_at: BigInt(Date.now() + 10),
		})

		const parsed = {
			parsedAt: Date.now(),
			extraction: {
				type: 'next_step_found' as const,
				nextStepType: 'describe-pr' as const,
				nextStepPrompt: '/rpi:describe-pr',
				nextStepSummary: 'Describe PR',
				taskReference: '',
			},
		}
		const finish = async (handoff = true, saveExtraction = true) => {
			// Replay the full stock outline completion, including its linked artifact.
			const stockCompletion = await readFile(
				resolve(
					import.meta.dirname,
					'../../../riptide-rpi-claude-plugin/skills/implement-outline/references/implement_outline_final_answer.md',
				),
				'utf8',
			)
			await db.insert(conversationEvents).values({
				organization_id: organizationId,
				task_id: f.taskId,
				session_id: f.source.id,
				resource_owner_user_id: owner,
				event_type: 'message',
				role: 'assistant',
				content: handoff ? stockCompletion : 'More research is required.',
				next_step_suggestion: handoff && saveExtraction ? parsed : null,
				created_at: BigInt(Date.now() + 100),
			})
			await db
				.update(sessions)
				.set({
					status: 'ready_for_input',
					next_step_suggestions: saveExtraction ? [parsed] : null,
				})
				.where(eq(sessions.id, f.source.id))
		}
		return { finish, resume }
	}

	async function finishCommittedDeliveryAfterRestart(flow: 'failed implementation' | 'continued outline') {
		const directory = await mkdtemp(join(tmpdir(), 'delivery-exit-'))
		try {
			const workspace = { ...target, directory }
			const remote = join(directory, '..', `${directory.split('/').at(-1)}.git`)
			const git = async (...args: string[]) => (await exec('git', args, { cwd: directory })).stdout.trim()
			await git('init', '--bare', remote)
			try {
				await git('init', '-b', 'main')
				await git('config', 'user.name', 'Delivery Fixture')
				await git('config', 'user.email', 'fixture@example.invalid')
				await writeFile(join(directory, 'answer.txt'), 'original\n')
				await git('add', 'answer.txt')
				await git('commit', '-m', 'Base')
				const baseSha = await git('rev-parse', 'HEAD')
				await git('remote', 'add', 'origin', remote)
				await git('push', 'origin', 'main')
				await git('switch', '-c', target.branch)
				const f = await fixture('merge', uuidv7(), workspace)
				const outline = flow === 'continued outline' ? await continueOutline(f, workspace) : null
				await db
					.update(sessions)
					.set({
						status: 'running',
						coding_agent: 'codelayer',
						provider: 'codex',
						model: 'gpt-5.4',
					})
					.where(eq(sessions.id, f.source.id))
				// A fixture worker leaves a real local commit and exits before any completion message.
				await expect(
					exec(
						'/bin/sh',
						['-ec', "printf 'wrong\\n' > answer.txt; git commit -am 'Implement answer'; exit 42"],
						{
							cwd: directory,
						},
					),
				).rejects.toMatchObject({ code: 42 })
				const originalSha = await git('rev-parse', 'HEAD')
				expect(await git('ls-remote', 'origin', 'refs/heads/feature')).toBe('')
				if (outline) {
					// The completion was saved before next-step extraction.
					await outline.finish(true, false)
				} else {
					await db.update(sessions).set({ status: 'failed' }).where(eq(sessions.id, f.source.id))
				}

				const hostId = f.source.host_id!
				const effectRuntime = createRuntimeWithTestPostgresLayer(db)
				const context = createMockDaemonContext({
					auth: createMockDaemonAuth({ organizationId, userId: 'owner', hostId }),
					services: { db, dbReadReplica: db, effectRuntime },
				})
				const shutdown = bindProcedureToRuntime(shutdownEffectProcedure, effectRuntime)
				const claim = () => call(claimDeliveryProcedure, {}, { context }).then(({ action }) => action)
				const complete = (
					action: DeliveryAction,
					evidence: { heads: DeliveryHead[]; recoveredCommits?: DeliveryCommit[] },
				) =>
					call(
						completeDeliveryProcedure,
						{ taskId: f.taskId, leaseId: action.leaseId, error: null, ...evidence },
						{ context },
					)
				const validate = (action: DeliveryAction) =>
					call(validateDeliveryProcedure, { taskId: f.taskId, leaseId: action.leaseId }, { context })
				const expireLease = async () => {
					const persisted = await f.state()
					await db
						.update(tasks)
						.set({
							automatic_delivery: { ...persisted, lease: { ...persisted.lease!, expiresAt: 0 } },
						})
						.where(eq(tasks.id, f.taskId))
				}
				const history = () => db.select().from(sessions).where(eq(sessions.task_id, f.taskId))
				const worker = async () => {
					const { managedSessionId } = await f.state()
					return (await history()).find(({ id }) => id === managedSessionId)
				}
				const prs: Array<Omit<typeof head, 'sha'>> = []
				const adapter = resolve(
					import.meta.dirname,
					'../../../riptide-daemon/src/lib/github/automatic-delivery.ts',
				)
				const hostProcess = async (action: DeliveryAction, discardReply = false) => {
					const { stdout } = await exec(
						'bun',
						[
							'--no-env-file',
							'-e',
							`
					import { execFileSync } from 'node:child_process'
					import { executeDeliveryAction, inspectCommittedImplementation } from ${JSON.stringify(adapter)}
					const [action, prs, discardReply] = process.argv.slice(1).map(value => JSON.parse(value))
					const commands = {
						run: async (binary, args, cwd) => {
							if (binary === 'git' && args[0] === 'remote') return 'https://github.com/test/delivery.git'
							if (binary === 'git') return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
							if (args[0] !== 'pr' || args[1] !== 'list') throw Error('Unexpected GitHub mutation')
							return JSON.stringify(prs.map(pr => ({
								number: pr.number,
								headRefOid: execFileSync('git', ['rev-parse', 'refs/remotes/origin/' + pr.branch], { cwd, encoding: 'utf8' }).trim(),
								headRefName: pr.branch, baseRefName: pr.base, state: 'OPEN',
								isDraft: false, mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED', labels: [],
							})))
						},
					}
					const evidence = action.kind === 'recover'
						? { heads: [], recoveredCommits: await inspectCommittedImplementation(action.targets, commands) }
						: { heads: await executeDeliveryAction(action, commands, async () => { throw Error('Unexpected merge') }) }
					if (discardReply) process.exit(43)
					console.log(JSON.stringify(evidence))
				`,
							JSON.stringify(action),
							JSON.stringify(prs),
							JSON.stringify(discardReply),
						],
						{ cwd: directory },
					)
					return JSON.parse(stdout) as { heads: DeliveryHead[]; recoveredCommits?: DeliveryCommit[] }
				}

				const abandoned = (await claim())!
				expect(abandoned?.kind).toBe('recover')
				expect(await validate(abandoned)).toEqual({ authorized: false })
				await expect(hostProcess(abandoned, true)).rejects.toMatchObject({ code: 43 })
				expect(await claim()).toBeNull()
				await expireLease()
				expect(await complete(abandoned, { heads: [] })).toEqual({ accepted: false })
				const [first, second] = await Promise.all([claim(), claim()])
				const recovered = (first ?? second)!
				expect([first, second].filter(Boolean)).toHaveLength(1)
				const proof = await hostProcess(recovered)
				expect(proof.recoveredCommits).toEqual([{ ...workspace, sha: originalSha }])
				expect(await complete(abandoned, proof)).toEqual({ accepted: false })
				expect(await complete(recovered, proof)).toEqual({ accepted: true })
				expect(await complete(recovered, proof)).toEqual({ accepted: false })
				expect(await worker()).toMatchObject({
					title: expect.stringMatching(/^delivery pr:/),
					working_directory: directory,
					prompt: expect.stringContaining(originalSha),
				})
				expect((await worker())?.prompt).toContain('Reuse that authorization without asking again')
				expect(await claim()).toBeNull()
				expect(await history()).toHaveLength(2)
				expect(await db.select().from(approvals).where(eq(approvals.task_id, f.taskId))).toEqual([])
				// The test publication worker pushes to real local Git. GitHub is the fixture below.
				await git('push', '-u', 'origin', target.branch)
				prs.push({ ...workspace, number: head.number, merged: false })
				await f.idle()
				const firstInspect = (await claim())!
				expect(await complete(firstInspect, await hostProcess(firstInspect))).toEqual({ accepted: true })
				expect(await f.state()).toMatchObject({ phase: 'review', passes: 1, heads: [{ sha: originalSha }] })
				expect(await worker()).toMatchObject({ prompt: expect.stringContaining(originalSha) })
				expect(await git('show', `${originalSha}:answer.txt`)).toBe('wrong')
				expect(
					await f.review({
						verdict: 'repair',
						findings: [
							{
								priority: 'P1',
								verified: true,
								related: true,
								detail: 'answer.txt must contain correct',
							},
						],
					}),
				).toBe(true)
				expect(await call(shutdown, { hostId }, { context })).toMatchObject({ sessionsUpdated: 1 })
				expect((await worker())?.status).toBe('failed')
				await claim()
				const repair = await worker()
				expect(repair).toMatchObject({
					title: expect.stringMatching(/^delivery repair:/),
					coding_agent: 'codelayer',
					provider: 'codex',
					working_directory: directory,
					prompt: expect.stringContaining('answer.txt must contain correct'),
				})
				expect(repair?.prompt).toContain(originalSha)
				await Promise.all([claim(), claim()])
				expect((await f.state()).managedSessionId).toBe(repair?.id)
				expect(await history()).toHaveLength(4)
				await writeFile(join(directory, 'answer.txt'), 'correct\n')
				await git('commit', '-am', 'Repair answer')
				await git('push', 'origin', target.branch)
				const repairedSha = await git('rev-parse', 'HEAD')
				expect(await git('rev-parse', 'HEAD^')).toBe(originalSha)
				await f.idle()
				const interruptedInspect = (await claim())!
				await expect(hostProcess(interruptedInspect, true)).rejects.toMatchObject({ code: 43 })
				expect(await f.state()).toMatchObject({ passes: 1, managedSessionId: null })
				await expireLease()
				const secondInspect = (await claim())!
				expect(secondInspect.leaseId).not.toBe(interruptedInspect.leaseId)
				expect(await complete(secondInspect, await hostProcess(secondInspect))).toEqual({ accepted: true })
				expect(await f.state()).toMatchObject({ phase: 'review', passes: 2, heads: [{ sha: repairedSha }] })
				expect(await worker()).toMatchObject({ prompt: expect.stringContaining(repairedSha) })
				expect(
					await f.review({
						heads: [{ ...workspace, number: head.number, sha: originalSha, merged: false }],
					}),
				).toBe(false)
				expect(await git('show', `${repairedSha}:answer.txt`)).toBe('correct')
				expect(await f.review()).toBe(true)
				await f.idle()
				const finalInspect = (await claim())!
				expect(await complete(finalInspect, await hostProcess(finalInspect))).toEqual({ accepted: true })
				const merge = (await claim())!
				expect(merge).toMatchObject({ kind: 'merge', heads: [{ sha: repairedSha, number: head.number }] })
				expect(await validate(merge)).toEqual({ authorized: true })
				expect(await claim()).toBeNull()
				const final = await f.state()
				expect(final).toMatchObject({ passes: 2, recoveryAttempts: 0 })
				expect(final.reviews.map((review) => review.heads[0]?.sha)).toEqual([originalSha, repairedSha])
				expect(await history()).toHaveLength(5)
				expect(prs).toHaveLength(1)
				expect(await git('ls-remote', '--heads', 'origin')).toBe(
					`${repairedSha}\trefs/heads/feature\n${baseSha}\trefs/heads/main`,
				)
				console.info(
					JSON.stringify({
						originalSha,
						repairedSha,
						baseSha,
						pr: head.number,
						passes: final.passes,
						workers: final.deliverySessionIds,
						recoveryAttempts: final.recoveryAttempts,
						mergeAuthorized: true,
					}),
				)
			} finally {
				await rm(remote, { recursive: true, force: true })
			}
		} finally {
			await rm(directory, { recursive: true, force: true })
		}
	}

	it(
		'recovers an unreported commit across host restarts, repairs on the same branch and reaches the merge gate',
		() => finishCommittedDeliveryAfterRestart('failed implementation'),
		30_000,
	)

	it(
		'publishes a continued outline once across host restarts without requesting approval again',
		() => finishCommittedDeliveryAfterRestart('continued outline'),
		30_000,
	)

	it('alerts once instead of publishing an unverifiable continued outline after a restart', async () => {
		const f = await fixture('pr-only', uuidv7())
		const outline = await continueOutline(f)
		await outline.finish()
		const auth = createMockDaemonAuth({ organizationId, userId: 'owner', hostId: f.source.host_id! })
		const context = createMockDaemonContext({
			auth,
			services: { db, dbReadReplica: db, effectRuntime: createRuntimeWithTestPostgresLayer(db) },
		})
		const claim = () => call(claimDeliveryProcedure, {}, { context }).then(({ action }) => action)
		const abandoned = (await claim())!
		expect(abandoned.kind).toBe('recover')
		const state = await f.state()
		await db
			.update(tasks)
			.set({
				automatic_delivery: { ...state, lease: { ...state.lease!, expiresAt: 0 } },
			})
			.where(eq(tasks.id, f.taskId))
		const restarted = (await claim())!
		expect(restarted.kind).toBe('recover')
		expect(restarted.leaseId).not.toBe(abandoned.leaseId)
		const failure = 'The assigned checkout contains uncommitted changes.'
		const complete = (leaseId: string) =>
			call(
				completeDeliveryProcedure,
				{
					taskId: f.taskId,
					leaseId,
					heads: [],
					error: failure,
				},
				{ context },
			)
		expect(await complete(abandoned.leaseId)).toEqual({ accepted: false })
		expect(await complete(restarted.leaseId)).toEqual({ accepted: true })
		expect(await complete(restarted.leaseId)).toEqual({ accepted: false })
		await claim()
		await claim()
		const delivery = await f.state()
		expect(delivery).toMatchObject({
			phase: 'attention',
			attention: expect.stringContaining(failure),
			blockerAlert: { origin: { status: 'delivered' } },
		})
		const events = await db.select().from(conversationEvents).where(eq(conversationEvents.session_id, f.source.id))
		expect(
			events.filter((event) => event.event_type === 'system' && event.content?.includes('delivery_blocker')),
		).toHaveLength(1)
		const history = await db.select().from(sessions).where(eq(sessions.task_id, f.taskId))
		expect(history.some(({ title }) => title?.startsWith('delivery pr:'))).toBe(false)
		expect(await db.select().from(approvals).where(eq(approvals.task_id, f.taskId))).toEqual([])
	})

	it('holds a failed validation without starting delivery and resumes only after a new successful handoff', async () => {
		const f = await fixture('pr-only', uuidv7())
		const now = Date.now()
		await f.report('The benchmark failed. A later run can use /rpi:describe-pr after it passes.', 'assistant', now)
		await f.claim()
		await f.claim()
		expect(await f.state()).toMatchObject({
			phase: 'attention',
			attention: expect.stringContaining('without the Describe PR handoff'),
			managedSessionId: null,
			deliverySessionIds: [],
		})

		await f.report('Please rerun the benchmark.', 'user', now + 1)
		await f.claim()
		expect((await f.state()).deliverySessionIds).toEqual([])

		await f.report('The benchmark passed and implementation was validated.\n\n' + prHandoff, 'assistant', now + 2)
		await f.claim()
		await f.claim()
		expect(await f.state()).toMatchObject({ phase: 'pr', deliverySessionIds: [expect.any(String)] })
	})

	it('does not reuse an old Describe PR extraction from an outline', async () => {
		const f = await fixture('pr-only', uuidv7())
		const outline = await continueOutline(f)
		await outline.finish(false)
		const context = createMockDaemonContext({
			auth: createMockDaemonAuth({ organizationId, userId: 'owner', hostId: f.source.host_id! }),
			services: { db, dbReadReplica: db, effectRuntime: createRuntimeWithTestPostgresLayer(db) },
		})
		expect(await call(claimDeliveryProcedure, {}, { context })).toMatchObject({ action: null })
		expect(await f.state()).toBeNull()
	})

	it('does not inherit the owner handoff after a collaborator continues the outline', async () => {
		const f = await fixture('pr-only', uuidv7())
		const outline = await continueOutline(f)
		await db.insert(conversationEvents).values({
			organization_id: organizationId,
			task_id: f.taskId,
			session_id: f.source.id,
			resource_owner_user_id: 'owner',
			event_type: 'message',
			role: 'user',
			user_id: 'collaborator',
			content: 'Open the pull request.',
			created_at: BigInt(Date.now() + 20),
		})
		await outline.finish()
		const context = createMockDaemonContext({
			auth: createMockDaemonAuth({ organizationId, userId: 'owner', hostId: f.source.host_id! }),
			services: { db, dbReadReplica: db, effectRuntime: createRuntimeWithTestPostgresLayer(db) },
		})
		expect(await call(claimDeliveryProcedure, {}, { context })).toMatchObject({ action: null })
		expect(await f.state()).toBeNull()
	})

	it('retries capacity in the approved publication session and delivers the reviewed commit', async () => {
		const directory = await mkdtemp(join(tmpdir(), 'delivery-capacity-'))
		try {
			const checkout = join(directory, 'checkout')
			const remote = join(directory, 'remote.git')
			const workspace = { ...target, directory: checkout }
			const git = async (...args: string[]) => (await exec('git', args, { cwd: checkout })).stdout.trim()
			await exec('git', ['init', '--bare', remote], { cwd: directory })
			await exec('git', ['init', '-b', target.base, checkout], { cwd: directory })
			await git('config', 'user.name', 'Delivery Fixture')
			await git('config', 'user.email', 'fixture@example.invalid')
			await writeFile(join(checkout, 'answer.txt'), 'base\n')
			await git('add', 'answer.txt')
			await git('commit', '-m', 'Base')
			await git('remote', 'add', 'origin', remote)
			await git('push', 'origin', target.base)

			const deployments = join(directory, 'deployments.log')
			await writeFile(
				join(remote, 'hooks', 'post-receive'),
				[
					'#!/bin/sh',
					'set -eu',
					'while read -r old new ref; do',
					'  if [ "$ref" = refs/heads/main ]; then',
					'    git show "$new:answer.txt" > ../deployed.txt',
					'    printf "%s\\n" "$new" >> ../deployments.log',
					'  fi',
					'done',
					'',
				].join('\n'),
				{ mode: 0o755 },
			)
			await git('switch', '-c', target.branch)

			const f = await fixture('merge', uuidv7(), workspace)
			const authorized = await f.state()
			await db
				.update(sessions)
				.set({ coding_agent: 'codelayer', provider: 'codex', model: 'gpt-5.4' })
				.where(eq(sessions.id, f.source.id))
			await writeFile(join(checkout, 'answer.txt'), 'approved delivery\n')
			await git('commit', '-am', 'Implement answer')
			const sha = await git('rev-parse', 'HEAD')

			const effectRuntime = createRuntimeWithTestPostgresLayer(db)
			const context = createMockDaemonContext({
				auth: createMockDaemonAuth({ organizationId, userId: 'owner', hostId: authorized.hostId }),
				services: { db, dbReadReplica: db, effectRuntime },
			})
			const claim = () => call(claimDeliveryProcedure, {}, { context }).then(({ action }) => action)
			expect(await claim()).toBeNull()
			const publication = await f.state()
			expect(publication).toMatchObject({ phase: 'pr', passes: 0, recoveryAttempts: 0 })
			const workerId = publication.managedSessionId!
			const history = () => db.select().from(sessions).where(eq(sessions.task_id, f.taskId))
			const worker = (await history()).find(({ id }) => id === workerId)
			expect(worker).toMatchObject({
				task_id: f.taskId,
				coding_agent: 'codelayer',
				provider: 'codex',
				working_directory: checkout,
				title: expect.stringMatching(/^delivery pr:/),
			})
			await db.update(sessions).set({ status: 'running' }).where(eq(sessions.id, workerId))

			const retry = resolve(
				import.meta.dirname,
				'../../../riptide-daemon/src/agents/codelayer/codex-capacity-retry.ts',
			)
			// Use the actual retry wrapper with a simulated Codex stream. The worker's
			// successful continuation performs a real push to the local bare remote.
			const { stdout } = await exec(
				'bun',
				[
					'--no-env-file',
					'-e',
					`
					import assert from 'node:assert/strict'
					import { execFileSync } from 'node:child_process'
					import { withCodexCapacityRetry } from ${JSON.stringify(retry)}
					const [taskId, sessionId, branch] = process.argv.slice(1)
					const request = {
						prompt: [{ role: 'user', content: [{ type: 'text', text: 'Publish task ' + taskId }] }],
						providerOptions: { codex: { promptCacheKey: sessionId } },
					}
					let attempts = 0
					const model = withCodexCapacityRetry({
						specificationVersion: 'v3',
						provider: 'openai-codex',
						modelId: 'gpt-5.4',
						supportedUrls: {},
						doStream: async (options) => {
							assert.deepEqual(options, request)
							const fail = ++attempts === 1
							return {
								stream: new ReadableStream({
									start(controller) {
										controller.enqueue({ type: 'stream-start', warnings: [] })
										if (fail) {
											controller.enqueue({
												type: 'error',
												error: new Error('model_overloaded: The model is at capacity'),
											})
										} else {
											controller.enqueue({ type: 'text-start', id: 'text' })
											controller.enqueue({ type: 'text-delta', id: 'text', delta: 'publish' })
											controller.enqueue({ type: 'text-end', id: 'text' })
										}
										controller.close()
									},
								}),
							}
						},
					})
					const { stream } = await model.doStream(request)
					let result = ''
					for await (const part of stream) {
						assert.notEqual(part.type, 'error')
						if (part.type === 'text-delta') result += part.delta
					}
					assert.equal(result, 'publish')
					execFileSync('git', ['push', 'origin', branch], { stdio: 'pipe' })
					console.log(JSON.stringify({ attempts, taskId, sessionId }))
					`,
					f.taskId,
					workerId,
					target.branch,
				],
				{ cwd: checkout },
			)
			expect(JSON.parse(stdout)).toEqual({ attempts: 2, taskId: f.taskId, sessionId: workerId })
			expect(await git('ls-remote', 'origin', 'refs/heads/feature')).toBe(`${sha}\trefs/heads/feature`)
			await expect(readFile(deployments, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
			expect((await f.state()).managedSessionId).toBe(workerId)
			await f.idle()

			// Stub only GitHub. Keep checkout inspection, lease validation, merge and
			// deployment observable with real local Git and the post-receive hook.
			let merged = false
			let mergeCalls = 0
			let authorizationChecks = 0
			type Commands = { run: (binary: 'git' | 'gh', args: string[], cwd: string) => Promise<string> }
			const adapter = resolve(import.meta.dirname, '../../../riptide-daemon/src/lib/github/automatic-delivery.ts')
			const {
				executeDeliveryAction,
			}: {
				executeDeliveryAction: (
					action: DeliveryAction,
					commands: Commands,
					authorizeMerge: () => Promise<boolean>,
				) => Promise<DeliveryHead[]>
			} = await import(adapter)
			const commands: Commands = {
				run: async (binary, args) => {
					if (binary === 'git') {
						if (args[0] === 'remote') return 'https://github.com/test/delivery.git'
						return git(...args)
					}
					if (args[0] === 'api') {
						expect(args).toEqual(['api', 'repos/test/delivery'])
						return JSON.stringify({
							allow_merge_commit: false,
							allow_squash_merge: false,
							allow_rebase_merge: true,
						})
					}
					if (args[1] === 'merge') {
						expect(args).toEqual([
							'pr',
							'merge',
							String(head.number),
							'--repo',
							target.repository,
							'--rebase',
							'--match-head-commit',
							sha,
						])
						expect(merged).toBe(false)
						await git('push', 'origin', `${sha}:refs/heads/main`)
						mergeCalls += 1
						merged = true
						return ''
					}
					expect(args.slice(0, 2)).toEqual(['pr', 'list'])
					return JSON.stringify([
						{
							number: head.number,
							headRefOid: sha,
							headRefName: target.branch,
							baseRefName: target.base,
							state: merged ? 'MERGED' : 'OPEN',
							isDraft: false,
							mergeStateStatus: 'CLEAN',
							reviewDecision: 'APPROVED',
							labels: [],
						},
					])
				},
			}
			const run = async (action: DeliveryAction) => {
				const heads = await executeDeliveryAction(action, commands, async () => {
					authorizationChecks += 1
					const proof = await call(
						validateDeliveryProcedure,
						{ taskId: f.taskId, leaseId: action.leaseId },
						{ context },
					)
					return proof.authorized
				})
				const result = await call(
					completeDeliveryProcedure,
					{ taskId: f.taskId, leaseId: action.leaseId, heads, error: null },
					{ context },
				)
				expect(result).toEqual({ accepted: true })
			}
			const inspect = (await claim())!
			expect(inspect).toMatchObject({ kind: 'inspect', taskId: f.taskId })
			await run(inspect)
			expect(await f.state()).toMatchObject({ phase: 'review', passes: 1, heads: [{ sha }] })
			// Independently inspect the pushed content before reporting on that head.
			expect(await git('show', 'origin/feature:answer.txt')).toBe('approved delivery')
			expect(await f.review()).toBe(true)
			await f.idle()
			const finalInspect = (await claim())!
			expect(finalInspect.kind).toBe('inspect')
			await run(finalInspect)
			const merge = (await claim())!
			expect(merge).toMatchObject({ kind: 'merge', taskId: f.taskId, heads: [{ sha }] })
			await run(merge)
			const archive = (await claim())!
			expect(archive.kind).toBe('archive')
			await run(archive)

			expect(await readFile(deployments, 'utf8')).toBe(`${sha}\n`)
			expect(await readFile(join(directory, 'deployed.txt'), 'utf8')).toBe('approved delivery\n')
			expect(await git('ls-remote', 'origin', 'refs/heads/main')).toBe(`${sha}\trefs/heads/main`)
			expect(mergeCalls).toBe(1)
			expect(authorizationChecks).toBe(1)
			expect(await db.select().from(approvals).where(eq(approvals.task_id, f.taskId))).toEqual([])
			expect(await f.state()).toMatchObject({
				phase: 'archived',
				authorizedBy: authorized.authorizedBy,
				authorizedAt: authorized.authorizedAt,
				sourceSessionId: f.source.id,
				passes: 1,
				recoveryAttempts: 0,
				attention: null,
			})
			expect(await history()).toHaveLength(3)
			expect(await claim()).toBeNull()
		} finally {
			await rm(directory, { recursive: true, force: true })
		}
	}, 30_000)

	const confirmed = { status: 'delivered', receipt: 'T_TEST/C_TEST/1710000000.000002' } as const
	const mergedHead = { ...head, merged: true, draft: false }

	async function alertFixture(send: () => Promise<DeliveryAlertReceipt> = async () => confirmed) {
		const hostId = uuidv7()
		const f = await fixture('pr-only', hostId)
		await db
			.insert(organizationSettings)
			.values({
				organization_id: organizationId,
				slack_integration_enabled: true,
			})
			.onConflictDoUpdate({
				target: organizationSettings.organization_id,
				set: { slack_integration_enabled: true },
			})
		await db
			.insert(slackIntegrations)
			.values({
				organization_id: organizationId,
				slack_team_id: 'T_TEST',
				bot_access_token: 'test-only',
				bot_user_id: 'B_TEST',
				scopes: 'chat:write',
				connected_by_user_id: 'owner',
			})
			.onConflictDoNothing()
		const [automation] = await db
			.insert(slackNotificationAutomations)
			.values({
				name: 'Test blocker routing',
				organization_id: organizationId,
				channel_id: 'C_TEST',
				event_types: ['comment'],
				created_by_user_id: 'owner',
			})
			.returning()
		const sends: Array<{ channelId: string; threadTs?: string; manualMergeOfferId?: string; reason?: string }> = []
		const slack = Layer.effect(
			SlackService,
			Effect.gen(function* () {
				const service = yield* SlackService
				return {
					...service,
					sendDeliveryBlocker: (input: Parameters<typeof service.sendDeliveryBlocker>[0]) =>
						Effect.promise(() => {
							sends.push(input)
							return send()
						}),
				}
			}),
		).pipe(Layer.provide(fakeSlackLayer))
		const runtime = createRuntimeWithTestPostgresLayer(db, { slack })
		const context = createMockDaemonContext({
			auth: createMockDaemonAuth({ organizationId, userId: 'owner', hostId }),
			services: { db, dbReadReplica: db, effectRuntime: runtime },
		})
		const configure = (routes: z.infer<typeof DeliveryAlertRoutesInputSchema>, userId = 'owner') =>
			call(
				configureDeliveryAlertsProcedure,
				{ taskId: f.taskId, routes },
				{
					context: createMockApiContext({
						auth: createMockApiAuth({ organizationId, userId }),
						services: { db, dbReadReplica: db },
					}),
				},
			)
		const origin = { kind: 'session' as const, sessionId: f.source.id }
		const slackAutomationId = automation!.id
		const fork = vi.spyOn(runtime, 'runFork')
		const heartbeat = async (supportsObservation = false, supportsMergedPublicationRecovery = false) => {
			const start = fork.mock.results.length
			const response = await call(
				claimDeliveryProcedure,
				{ supportsObservation, supportsMergedPublicationRecovery },
				{ context },
			)
			for (const { value } of fork.mock.results.slice(start)) await Effect.runPromise(Fiber.await(value))
			return response
		}
		const completeAction = (leaseId: string, heads: DeliveryHead[], error: string | null = null) =>
			call(completeDeliveryProcedure, { taskId: f.taskId, leaseId, heads, error }, { context })
		const completeObservedMerge = (leaseId: string) => completeAction(leaseId, [mergedHead])
		const block = () => db.update(sessions).set({ status: 'interrupted' }).where(eq(sessions.id, f.source.id))
		const notices = async () =>
			(await db.select().from(conversationEvents).where(eq(conversationEvents.session_id, f.source.id))).filter(
				(event) => event.event_type === 'system' && event.content?.includes('delivery_blocker'),
			)
		const thread = async () => {
			await db.insert(slackNotificationThreads).values({
				automation_id: slackAutomationId,
				task_id: f.taskId,
				organization_id: organizationId,
				channel_id: 'C_TEST',
				root_thread_ts: '1710000000.000001',
				status: 'ready',
			})
			return { kind: 'slack' as const, automationId: slackAutomationId }
		}
		return {
			...f,
			configure,
			block,
			heartbeat,
			completeObservedMerge,
			completeAction,
			notices,
			origin,
			slackAutomationId,
			sends,
			thread,
		}
	}

	it.each([
		'exact',
		'changed head',
		'changed evidence',
		'approval arrives',
		'collaborator',
		'wrong head',
		'checkpoint reconciled',
		'checkpoint evidence absent',
		'checkpoint evidence changed',
		'checkpoint task changes',
		'checkpoint evidence missing prior head',
		'checkpoint evidence written by collaborator',
		'checkpoint approval arrives',
		'checkpoint with automatic merge',
	] as const)(
		'uses fresh merged evidence for a review submitted without a running review session (%s)',
		async (scenario) => {
			const reconcileCheckpoint = scenario.startsWith('checkpoint ')
			const f = await fixture(scenario === 'checkpoint with automatic merge' ? 'merge' : 'pr-only', uuidv7())
			await f.reachReview()
			expect(await f.review()).toBe(true)
			await f.idle()
			const before = await f.state()
			const merged = { ...before.heads[0]!, sha: 'c'.repeat(40), merged: true, draft: false }
			const previousReview = {
				...before.reviews[0]!,
				verdict: 'repair' as const,
				humanCheckpointsSatisfied: !reconcileCheckpoint,
				automaticMergeAllowed: scenario === 'checkpoint with automatic merge',
			}
			await db
				.update(tasks)
				.set({
					automatic_delivery: {
						...before,
						phase: 'attention',
						managedSessionId: null,
						managedAt: Date.now() - 10 * 60_000,
						recoveryAttempts: 1,
						attention: 'The previous head needed repair.',
						reviews: [previousReview],
						attentionObservation: { checkedAt: Date.now() - 1_000, heads: [merged] },
					},
					...(reconcileCheckpoint ? { ticket_description: 'Verified delivery at the new head.' } : {}),
				})
				.where(eq(tasks.id, f.taskId))
			const [evidence] = await db
				.insert(artifacts)
				.values({
					task_id: f.taskId,
					organization_id: organizationId,
					resource_owner_user_id: 'owner',
					created_by: 'owner',
					file_name: 'independent-review.md',
					content: 'Independent review passed at ' + merged.sha,
					content_hash: 'fixture',
				})
				.returning()
			const [checkpointEvidence] = reconcileCheckpoint
				? await db
						.insert(artifacts)
						.values({
							task_id: f.taskId,
							organization_id: organizationId,
							resource_owner_user_id: 'owner',
							created_by:
								scenario === 'checkpoint evidence written by collaborator' ? 'collaborator' : 'owner',
							file_name: 'owner-decision.md',
							content:
								scenario === 'checkpoint evidence missing prior head'
									? merged.sha
									: `Owner confirms main-only delivery from ${previousReview.heads[0]!.sha} to ${merged.sha}`,
							content_hash: 'fixture',
						})
						.returning()
				: []
			const input = {
				taskId: f.taskId,
				review: {
					requestId: uuidv7(),
					artifactId: evidence!.id,
					checkpointEvidenceArtifactId:
						scenario === 'checkpoint evidence absent' ? undefined : checkpointEvidence?.id,
					heads: [scenario === 'wrong head' ? { ...merged, sha: 'b'.repeat(40) } : merged],
					humanCheckpointsSatisfied: true as const,
				},
			}
			const submit = () =>
				call(submitPostMergeReviewProcedure, input, {
					context: createMockApiContext({
						auth: createMockApiAuth({
							organizationId,
							userId: scenario === 'collaborator' ? 'collaborator' : 'owner',
						}),
						services: { db, dbReadReplica: db },
					}),
				})
			if (
				scenario === 'collaborator' ||
				scenario === 'wrong head' ||
				scenario === 'checkpoint evidence absent' ||
				scenario === 'checkpoint evidence missing prior head' ||
				scenario === 'checkpoint evidence written by collaborator' ||
				scenario === 'checkpoint with automatic merge'
			) {
				await expect(submit()).rejects.toMatchObject({
					code: scenario === 'collaborator' ? 'FORBIDDEN' : 'CONFLICT',
				})
				expect((await f.state()).postMergeReview).toBeUndefined()
				return
			}
			expect(await submit()).toMatchObject({ review: { status: 'verifying', authorizedBy: 'owner' } })
			expect((await f.state()).phase).toBe('attention')
			const observation = await f.claim(true)
			expect(observation?.kind).toBe('observe')
			if (scenario === 'checkpoint task changes') {
				await db
					.update(tasks)
					.set({ ticket_description: 'New work after review submission.' })
					.where(eq(tasks.id, f.taskId))
				expect(await f.complete(observation!.leaseId, [merged])).toBe(false)
				expect(await f.claim(true)).toBeNull()
				expect(await f.state()).toMatchObject({
					phase: 'attention',
					postMergeReview: { status: 'rejected' },
				})
				return
			}
			if (scenario === 'changed evidence')
				await db
					.update(artifacts)
					.set({ content: 'Edited evidence for ' + merged.sha })
					.where(eq(artifacts.id, evidence!.id))
			if (scenario === 'checkpoint evidence changed')
				await db
					.update(artifacts)
					.set({ content: `Edited owner decision for ${previousReview.heads[0]!.sha} and ${merged.sha}` })
					.where(eq(artifacts.id, checkpointEvidence!.id))
			if (scenario === 'approval arrives' || scenario === 'checkpoint approval arrives')
				await db.insert(approvals).values({
					task_id: f.taskId,
					session_id: f.source.id,
					organization_id: organizationId,
					user_id: 'owner',
					resource_owner_user_id: 'owner',
					host_id: f.source.host_id,
					status: 'pending',
				})
			expect(
				await f.complete(observation!.leaseId, [
					scenario === 'changed head' ? { ...merged, sha: 'd'.repeat(40) } : merged,
				]),
			).toBe(true)
			const completed = scenario === 'exact' || scenario === 'checkpoint reconciled'
			const after = await f.state()
			expect(after).toMatchObject({
				phase: completed ? 'archived' : 'attention',
				passes: before.passes,
				recoveryAttempts: 1,
				reviews: [previousReview],
				postMergeReview: { status: completed ? 'completed' : 'rejected' },
			})
			if (reconcileCheckpoint)
				expect(after.postMergeReview).toMatchObject({
					checkpointEvidenceArtifactId: checkpointEvidence!.id,
					checkpointEvidenceDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
					checkpointWorkRevisionDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
				})
			const [row] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
			expect(row?.archived).toBe(completed)
			if (completed)
				expect(await submit()).toMatchObject({
					review: { status: 'completed', verifiedAt: expect.any(Number) },
				})
		},
	)

	it.each([
		'changed',
		'merge',
		'no authority',
		'changed scope',
		'same',
		'pending',
		'owner',
		'exhausted',
		'legacy',
		'human gate',
		'checkout',
		'prior handoff',
	] as const)(
		'reuses strict inspection for a newer merged PR within the existing review budget (%s)',
		async (scenario) => {
			const f = await fixture(
				['merge', 'no authority', 'changed scope'].includes(scenario) ? 'merge' : 'pr-only',
				uuidv7(),
			)
			await f.reachReview()
			expect(await f.review()).toBe(true)
			await f.idle()
			const before = await f.state()
			const review = {
				...before.reviews[0]!,
				automaticMergeAllowed: scenario !== 'no authority',
				verdict: 'repair' as const,
				humanCheckpointsSatisfied: scenario !== 'human gate',
				findings: [{ priority: 'P2' as const, verified: true, related: true, detail: 'Earlier issue' }],
			}
			const merged = {
				...before.heads[0]!,
				merged: true,
				draft: false,
				...(scenario === 'same' ? {} : { sha: 'b'.repeat(40) }),
			}
			await db
				.update(tasks)
				.set({
					automatic_delivery: {
						...before,
						phase: 'attention',
						recoveryAttempts: 1,
						managedAt: Date.now() - 600_000,
						managedSessionId: null,
						attention: 'QA needed',
						...(scenario === 'prior handoff' && { observedHandoffRecovery: true }),
						passes: scenario === 'exhausted' ? 3 : 1,
						reviews: scenario === 'exhausted' ? [review, review, review] : [review],
					},
					...(scenario === 'owner' && {
						task_attention: {
							id: uuidv7(),
							revision: 1,
							authorizedBy: 'owner',
							kind: 'owner_input',
							reason: 'Confirm consent.',
							responsible: 'QA',
							nextAction: 'Check approval.',
							openedAt: Date.now(),
							updatedAt: Date.now(),
						},
					}),
				})
				.where(eq(tasks.id, f.taskId))
			if (scenario === 'changed scope')
				await db
					.update(tasks)
					.set({ ticket_description: 'Measure with real usage' })
					.where(eq(tasks.id, f.taskId))
			const claim = () => f.claim(true, false, scenario !== 'legacy')
			const observation = await claim()
			expect(observation?.kind).toBe('observe')
			if (scenario === 'pending')
				await db.insert(approvals).values({
					task_id: f.taskId,
					session_id: f.source.id,
					organization_id: organizationId,
					user_id: 'owner',
					resource_owner_user_id: 'owner',
					host_id: f.source.host_id,
					status: 'pending',
				})
			expect(await f.complete(observation!.leaseId, [merged])).toBe(true)
			if (scenario !== 'changed' && scenario !== 'merge' && scenario !== 'checkout') {
				expect(await f.state()).toMatchObject({ phase: 'attention', recoveryAttempts: 1 })
				return
			}
			expect(await f.state()).toMatchObject({
				phase: 'inspect',
				passes: 1,
				recoveryAttempts: 1,
				mergedPublicationRecovery: true,
			})
			const inspect = await claim()
			expect(inspect?.kind).toBe('inspect')
			if (scenario === 'checkout') {
				await f.complete(inspect!.leaseId, [], DELIVERY_CHECKOUT_BLOCKER)
				expect(await f.state()).toMatchObject({ phase: 'attention', passes: 1, recoveryAttempts: 1 })
				return
			}
			await f.complete(inspect!.leaseId, [merged])
			expect(await f.state()).toMatchObject({ phase: 'review', passes: 2, recoveryAttempts: 1, heads: [merged] })
			expect(await f.review({ automaticMergeAllowed: scenario === 'merge' })).toBe(true)
			await f.idle()
			const recheck = await claim()
			expect(recheck?.kind).toBe('inspect')
			await f.complete(recheck!.leaseId, [merged])
			const archive = await claim()
			expect(archive?.kind).toBe('archive')
			await f.complete(archive!.leaseId, [merged])
			expect(await f.state()).toMatchObject({ phase: 'archived', passes: 2, recoveryAttempts: 1 })
		},
	)

	it.each(['exact merge', 'different head', 'still open', 'owner input', 'pending approval'] as const)(
		'reconciles stale delivery blockers only for reviewed completion with no outstanding gates (%s)',
		async (scenario) => {
			const f = await fixture('pr-only', uuidv7())
			await f.reachReview()
			expect(await f.review()).toBe(true)
			await f.idle()
			const before = await f.state()
			await db
				.update(tasks)
				.set({
					automatic_delivery: {
						...before,
						phase: 'attention',
						managedSessionId: null,
						managedAt: Date.now() - 10 * 60_000,
						recoveryAttempts: 1,
						attention: 'Verification expired after the review completed.',
					},
					...(scenario === 'owner input' && {
						task_attention: {
							id: uuidv7(),
							revision: 1,
							authorizedBy: 'owner',
							kind: 'owner_input',
							reason: 'Confirm the release checklist.',
							responsible: 'Task owner',
							nextAction: 'Check production acceptance.',
							openedAt: Date.now(),
							updatedAt: Date.now(),
						},
					}),
				})
				.where(eq(tasks.id, f.taskId))
			const action = await f.claim(true)
			expect(action?.kind).toBe('observe')
			if (scenario === 'pending approval')
				await db.insert(approvals).values({
					task_id: f.taskId,
					session_id: f.source.id,
					organization_id: organizationId,
					user_id: 'owner',
					resource_owner_user_id: 'owner',
					host_id: f.source.host_id,
					status: 'pending',
				})
			expect(
				await f.complete(action!.leaseId, [
					{
						...before.heads[0]!,
						merged: scenario !== 'still open',
						draft: false,
						...(scenario === 'different head' && { sha: 'b'.repeat(40) }),
					},
				]),
			).toBe(true)
			const [row] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
			const completed = scenario === 'exact merge'
			expect(row?.archived).toBe(completed)
			expect(await f.state()).toMatchObject({
				phase: completed ? 'archived' : 'attention',
				reviews: before.reviews,
			})
		},
	)

	it('reconciles an existing managed blocker and fences a grant revoked before dispatch', async () => {
		const f = await fixture()
		const [project] = await db
			.insert(projects)
			.values({
				name: 'Personal delivery',
				organization_id: organizationId,
				created_by: 'owner',
				resource_owner_user_id: 'owner',
				repositories: [],
			})
			.returning()
		await db
			.update(tasks)
			.set({
				project_id: project!.id,
				automatic_delivery: {
					...(await f.state()),
					phase: 'attention',
					attention: 'Private diagnostic',
					heads: [head],
					attentionDiagnosis: { reason: 'Missing evidence.', nextAction: 'Confirm the branch.' },
				},
			})
			.where(eq(tasks.id, f.taskId))
		const dir = await mkdtemp(join(tmpdir(), 'standing-managed-slack-'))
		const grant = join(dir, 'route.json')
		const appOrigin = 'http://127.0.0.1:5175'
		const route = {
			schemaVersion: 2,
			routeId: uuidv7(),
			organizationId,
			ownerId: 'owner',
			projectIds: [project!.id],
			appOrigin,
			teamId: 'TSTANDING',
			channelId: 'DSTANDING',
			botUserId: 'USTANDINGBOT',
			recipientUserId: 'USTANDINGOWNER',
			executable: '/bin/false',
			script: '/unused-provider',
			providerConfigFile: '/unused-config',
		}
		vi.stubEnv('APP_ORIGIN', appOrigin)
		vi.stubEnv('HUMANLAYER_LOCAL_STANDING_SLACK_ALERT_RELAY_FILE', grant)
		try {
			expect(await f.locked(reserveDeliveryBlockerAlerts)).toEqual([])
			const before = (await f.state()).blockerAlert!
			expect(before.slack).toEqual({ status: 'unavailable' })

			await writeFile(grant, JSON.stringify(route), { mode: 0o600 })
			const [dispatch] = await f.locked(reserveDeliveryBlockerAlerts)
			expect(dispatch).toMatchObject({
				taskId: f.taskId,
				alertId: before.id,
				relayRouteId: route.routeId,
				standing: { projectId: project!.id, taskLabel: 'Deliver' },
				slots: ['slack'],
			})
			expect(await f.locked((tx) => validateSlackBlockerDispatch(tx, dispatch!))).toMatchObject({
				slots: ['slack'],
				guidance: 'Missing evidence. Confirm the branch.',
				githubUrl: 'https://github.com/test/delivery/pull/12',
			})

			await rm(grant)
			expect(await f.locked((tx) => validateSlackBlockerDispatch(tx, dispatch!))).toEqual({ slots: [] })
			await f.locked((tx) => finishSlackBlockerDispatch(tx, dispatch!, { kind: 'preflight', canceled: true }))
			await writeFile(grant, JSON.stringify({ ...route, routeId: uuidv7() }), { mode: 0o600 })
			const [retry] = await f.locked(reserveDeliveryBlockerAlerts)
			expect(retry).toMatchObject({ alertId: before.id, slots: ['slack'] })
			await f.locked((tx) =>
				finishSlackBlockerDispatch(tx, retry!, { kind: 'provider', result: { status: 'unknown' } }),
			)

			await writeFile(grant, JSON.stringify({ ...route, routeId: uuidv7() }), { mode: 0o600 })
			expect(await f.locked(reserveDeliveryBlockerAlerts)).toEqual([])
			expect((await f.state()).blockerAlert).toMatchObject({
				id: before.id,
				slackRoute: 'standing',
				slack: { status: 'unknown' },
			})
		} finally {
			vi.unstubAllEnvs()
			await rm(dir, { recursive: true, force: true })
		}
	})

	it('confirms both authorized routes independently and does not repost on heartbeat replay', async () => {
		const f = await alertFixture()
		await expect(
			f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin }, 'non-owner'),
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await f.block()
		await f.heartbeat()
		await f.heartbeat()
		const [notice] = await f.notices()
		expect(await f.notices()).toHaveLength(1)
		expect((await f.state()).blockerAlert).toMatchObject({
			slack: confirmed,
			origin: { status: 'delivered', receipt: notice!.id },
		})
		expect(f.sends).toHaveLength(1)
	})

	async function makeObservationDue(f: Awaited<ReturnType<typeof fixture>>) {
		await db
			.update(tasks)
			.set({ automatic_delivery: { ...(await f.state()), managedAt: Date.now() - 61_000 } })
			.where(eq(tasks.id, f.taskId))
	}

	it.each(['clean', 'repair'] as const)(
		'resumes at the same head and respects a subsequent %s verdict',
		async (verdict) => {
			const f = await fixture()
			await f.reachReview()
			const checks = [{ workflow: 'CI', job: 'test' }]
			expect(await f.review({ verdict: 'blocked', githubCheckBlockers: checks })).toBe(true)
			await f.idle()
			await f.claim()
			await f.idle()
			await f.claim()
			const blocked = await f.state()
			expect(blocked).toMatchObject({
				phase: 'attention',
				managedSessionId: null,
				recoveryAttempts: 1,
				passes: 1,
			})
			const observed = { ...head, draft: false, githubChecksPassed: true as const }
			for (const result of [
				{ ...head, draft: false },
				{ ...observed, sha: 'b'.repeat(40) },
				{ ...observed, draft: true },
			]) {
				await makeObservationDue(f)
				const observation = await f.claim(true, true)
				expect(observation).toMatchObject({ kind: 'observe', githubCheckRetry: checks })
				expect(await f.complete(observation!.leaseId, [result])).toBe(true)
				expect((await f.state()).phase).toBe('attention')
			}
			await makeObservationDue(f)
			const observation = await f.claim(true, true)
			expect(await f.complete(observation!.leaseId, [observed])).toBe(true)
			expect(await f.complete(observation!.leaseId, [observed])).toBe(false)
			expect(await f.claim(true)).toBeNull()
			expect(await f.state()).toMatchObject({
				phase: 'inspect',
				githubCheckRetryStarted: true,
				recoveryAttempts: 1,
				passes: 1,
			})
			const inspect = await f.claim(true, true)
			expect(inspect?.kind).toBe('inspect')
			expect(await f.complete(inspect!.leaseId)).toBe(true)
			expect(await f.state()).toMatchObject({ phase: 'review', passes: 2, reviews: blocked.reviews })
			if (verdict === 'repair') {
				const findings = [
					{ priority: 'P2', verified: true, related: true, detail: 'Requires an implementation change' },
				] as const
				const sessionIds = (await f.state()).deliverySessionIds
				expect(await f.review({ verdict, findings: [...findings] })).toBe(true)
				await f.idle()
				expect(await f.claim(true, true)).toBeNull()
				const state = await f.state()
				expect(state).toMatchObject({ phase: 'attention', deliverySessionIds: sessionIds, recoveryAttempts: 1 })
				expect(state.reviews.at(-1)?.findings).toEqual(findings)
				return
			}
			expect(await f.review()).toBe(true)
			await f.idle()
			const reinspection = await f.claim(true, true)
			expect(reinspection?.kind).toBe('inspect')
			expect(await f.complete(reinspection!.leaseId)).toBe(true)
			const merge = await f.claim(true, true)
			expect(merge).toMatchObject({ kind: 'merge', githubCheckRetry: checks })
		},
	)

	it('accepts on-time Describe PR completion when the heartbeat polls late', async () => {
		const f = await fixture()
		await f.claim()
		const state = await f.state()
		const now = Date.now()
		await db
			.update(tasks)
			.set({ automatic_delivery: { ...state, managedAt: now - 31 * 60_000 } })
			.where(eq(tasks.id, f.taskId))
		await db
			.update(sessions)
			.set({ status: 'ready_for_input', updated_at: BigInt(now - 2 * 60_000) })
			.where(eq(sessions.id, state.managedSessionId!))
		expect(await f.claim()).toMatchObject({ kind: 'inspect' })
		expect(await f.state()).toMatchObject({ phase: 'inspect', recoveryAttempts: 0, passes: 0 })
	})

	const published = { ...head, draft: false }
	async function stopHandoff(f: Awaited<ReturnType<typeof fixture>>, review = false) {
		if (review) await f.reachReview()
		else await f.claim()
		const state = await f.state()
		await db
			.update(tasks)
			.set({ automatic_delivery: { ...state, managedAt: Date.now() - 31 * 60_000 } })
			.where(eq(tasks.id, f.taskId))
		await f.idle()
		expect(await f.claim()).toBeNull()
		await f.idle()
		expect(await f.claim()).toBeNull()
		expect(await f.state()).toMatchObject({ phase: 'attention', recoveryAttempts: 1, managedSessionId: null })
	}

	const claimRecovery = (f: Awaited<ReturnType<typeof fixture>>) =>
		f.locked((tx, task) => claimTaskDelivery(tx, task, true, true))

	async function refreshHandoff(f: Awaited<ReturnType<typeof fixture>>, heads: DeliveryHead[] = [published]) {
		await makeObservationDue(f)
		const observation = await claimRecovery(f)
		expect(observation?.kind).toBe('observe')
		expect(await f.complete(observation!.leaseId, heads)).toBe(true)
	}

	it.each([false, true])(
		'strictly verifies a published handoff, retaining the prior review pass (%s)',
		async (review) => {
			const f = await fixture()
			await stopHandoff(f, review)
			await refreshHandoff(f)
			const inspect = await claimRecovery(f)
			expect(inspect).toMatchObject({ kind: 'inspect', heads: [published] })
			expect(await f.complete(inspect!.leaseId, [published])).toBe(true)
			expect(await f.state()).toMatchObject({
				phase: 'review',
				passes: review ? 2 : 1,
				recoveryAttempts: 1,
				observedHandoffRecovery: true,
			})
			expect(await f.review()).toBe(true)
			await f.idle()
			const recheck = await claimRecovery(f)
			expect(recheck?.kind).toBe('inspect')
			expect(await f.complete(recheck!.leaseId, [published])).toBe(true)
			expect((await claimRecovery(f))?.kind).toBe('merge')
		},
	)

	it('requires every repository in a mixed open and already merged handoff', async () => {
		const f = await fixture()
		await stopHandoff(f)
		const other = { ...target, repository: 'test/another', directory: '/tmp/another' }
		await db
			.update(tasks)
			.set({ automatic_delivery: { ...(await f.state()), targets: [target, other] } })
			.where(eq(tasks.id, f.taskId))
		await refreshHandoff(f)
		expect((await f.state()).phase).toBe('attention')
		const both = [published, { ...mergedHead, ...other }]
		await refreshHandoff(f, both)
		const inspect = await claimRecovery(f)
		expect(inspect).toMatchObject({ kind: 'inspect', heads: both })
		expect(await f.complete(inspect!.leaseId, both)).toBe(true)
		expect(await f.state()).toMatchObject({ phase: 'review', passes: 1, heads: both })
	})

	it('stops a recovered handoff if an approval appears before strict verification completes', async () => {
		const f = await fixture()
		await stopHandoff(f)
		await refreshHandoff(f)
		const inspect = await claimRecovery(f)
		await db.insert(approvals).values({
			task_id: f.taskId,
			session_id: f.source.id,
			organization_id: organizationId,
			user_id: 'owner',
			resource_owner_user_id: 'owner',
			host_id: f.source.host_id,
			status: 'pending',
		})
		expect(await f.complete(inspect!.leaseId, [published])).toBe(false)
		expect(await claimRecovery(f)).toBeNull()
		expect(await f.state()).toMatchObject({ phase: 'attention', passes: 0, recoveryAttempts: 1 })
	})

	it('preserves PR-only authorization and confirmed alert receipts through handoff recovery', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await stopHandoff(f)
		await f.heartbeat()
		const before = await f.state()
		expect(before.blockerAlert).toMatchObject({ slack: confirmed, origin: { status: 'delivered' } })
		await refreshHandoff(f)
		const inspect = await claimRecovery(f)
		expect(await f.complete(inspect!.leaseId, [published])).toBe(true)
		expect(await f.review({ automaticMergeAllowed: false })).toBe(true)
		await f.idle()
		const recheck = await claimRecovery(f)
		expect(await f.complete(recheck!.leaseId, [published])).toBe(true)
		expect(await f.state()).toMatchObject({
			phase: 'inspect',
			blockerAlert: before.blockerAlert,
			manualMergeNotice: { reviewSessionId: expect.any(String) },
		})
		expect(f.sends).toHaveLength(1)
	})

	it.each(['dirty', 'drift', 'draft'] as const)(
		'cannot loop or launch QA when strict verification finds %s',
		async (issue) => {
			const f = await fixture()
			await stopHandoff(f)
			await refreshHandoff(f)
			const inspect = await claimRecovery(f)
			expect(inspect?.kind).toBe('inspect')
			const changed = issue === 'draft' ? { ...published, draft: true } : { ...published, sha: 'b'.repeat(40) }
			expect(
				await f.complete(
					inspect!.leaseId,
					issue === 'dirty' ? [] : [changed],
					issue === 'dirty' ? DELIVERY_CHECKOUT_BLOCKER : null,
				),
			).toBe(true)
			await refreshHandoff(f)
			expect(await f.state()).toMatchObject({
				phase: 'attention',
				passes: 0,
				recoveryAttempts: 1,
				observedHandoffRecovery: true,
				attention: expect.stringContaining(
					issue === 'dirty' ? DELIVERY_CHECKOUT_BLOCKER : 'changed before strict verification',
				),
			})
		},
	)

	it.each(['draft', 'incomplete', 'new scope', 'interrupted', 'changed review head', 'blocked verdict'] as const)(
		'keeps %s in attention after observation',
		async (reason) => {
			const f = await fixture()
			if (reason === 'blocked verdict') {
				await f.reachReview()
				await f.review({ verdict: 'blocked' })
				await f.idle()
				await f.claim()
				await f.idle()
				await f.claim()
			} else await stopHandoff(f, reason === 'changed review head')
			if (reason === 'new scope')
				await db.update(tasks).set({ ticket_description: 'new work' }).where(eq(tasks.id, f.taskId))
			if (reason === 'interrupted')
				await db
					.update(sessions)
					.set({ status: 'interrupted' })
					.where(eq(sessions.id, (await f.state()).deliverySessionIds[0]!))
			const observed =
				reason === 'changed review head'
					? { ...published, sha: 'b'.repeat(40) }
					: { ...published, draft: reason === 'draft' }
			await refreshHandoff(f, reason === 'incomplete' ? [] : [observed])
			expect((await f.state()).phase).toBe('attention')
			expect((await f.state()).observedHandoffRecovery).toBeUndefined()
		},
	)

	async function exhaustPublicationCheckout(f: Awaited<ReturnType<typeof alertFixture>>) {
		expect((await f.heartbeat()).action).toBeNull()
		await f.idle()
		const { action } = await f.heartbeat()
		expect(action?.kind).toBe('inspect')
		expect(await f.completeAction(action!.leaseId, [], DELIVERY_CHECKOUT_BLOCKER)).toEqual({ accepted: true })
		await f.idle()
		expect((await f.heartbeat()).action).toBeNull()
		expect(await f.state()).toMatchObject({
			phase: 'attention',
			attentionDuringPublication: true,
			attention: expect.stringContaining('No further automatic recovery'),
			passes: 0,
			recoveryAttempts: 1,
			reviews: [],
			heads: [],
			managedSessionId: null,
		})
	}

	async function observePublication(f: Awaited<ReturnType<typeof alertFixture>>, supportsRecovery = true) {
		await makeObservationDue(f)
		const { action } = await f.heartbeat(true, supportsRecovery)
		expect(action?.kind).toBe('observe')
		expect(await f.completeObservedMerge(action!.leaseId)).toEqual({ accepted: true })
	}

	it('rejoins a published and manually merged PR after exhausted checkout recovery, independently reviews and archives', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await exhaustPublicationCheckout(f)
		const before = await f.state()
		expect(before.blockerAlert?.slack).toMatchObject(confirmed)
		// An older host retains the observation, but cannot consume the recovery attempt.
		await observePublication(f, false)
		expect(await f.state()).toMatchObject({ phase: 'attention', attentionObservation: { heads: [mergedHead] } })
		expect((await f.state()).mergedPublicationRecovery).toBeUndefined()
		// An owner can add handoff evidence while blocked. The new independent review sees current task scope.
		await db
			.update(tasks)
			.set({ ticket_description: 'Manual merge and current acceptance criteria.' })
			.where(eq(tasks.id, f.taskId))
		await observePublication(f)
		expect(await f.state()).toMatchObject({
			phase: 'inspect',
			mergedPublicationRecovery: true,
			recoveryAttempts: 1,
			passes: 0,
			heads: [mergedHead],
			blockerAlert: before.blockerAlert,
		})
		expect((await f.heartbeat(true)).action).toBeNull()
		const { action: inspect } = await f.heartbeat(true, true)
		expect(inspect).toMatchObject({ kind: 'inspect', heads: [mergedHead] })
		expect(await f.completeObservedMerge(inspect!.leaseId)).toEqual({ accepted: true })
		const reviewing = await f.state()
		expect(reviewing).toMatchObject({ phase: 'review', passes: 1, recoveryAttempts: 1 })
		const [worker] = await db.select().from(sessions).where(eq(sessions.id, reviewing.managedSessionId!))
		expect(worker?.prompt).toContain('Do not amend, repair, or push the merged branch.')
		expect(worker?.prompt).toContain('Manual merge and current acceptance criteria.')
		expect(await f.review({ automaticMergeAllowed: false })).toBe(true)
		await f.idle()
		const { action: recheck } = await f.heartbeat(true, true)
		expect(recheck).toMatchObject({ kind: 'inspect', heads: [mergedHead] })
		expect(await f.completeObservedMerge(recheck!.leaseId)).toEqual({ accepted: true })
		const { action: archive } = await f.heartbeat(true, true)
		expect(archive).toMatchObject({ kind: 'archive', heads: [mergedHead] })
		expect(await f.completeObservedMerge(archive!.leaseId)).toEqual({ accepted: true })
		expect(await f.state()).toMatchObject({
			phase: 'archived',
			mergedPublicationRecovery: true,
			passes: 1,
			recoveryAttempts: 1,
			blockerAlert: before.blockerAlert,
			reviews: [{ heads: [mergedHead], automaticMergeAllowed: false }],
		})
		const [task] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		expect(task?.archived).toBe(true)
		expect(f.sends).toHaveLength(1)
	})

	it.each([
		['a dirty checkout', [], DELIVERY_CHECKOUT_BLOCKER, DELIVERY_CHECKOUT_BLOCKER],
		['an open PR', [head], null, 'changed before strict verification'],
		[
			'a different merged head',
			[{ ...mergedHead, sha: 'b'.repeat(40) }],
			null,
			'changed before strict verification',
		],
	] as const)(
		'retains the blocker and cannot loop if strict inspection finds %s',
		async (_label, heads, error, reason) => {
			const f = await alertFixture()
			await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
			await exhaustPublicationCheckout(f)
			const checkout = await f.state()
			const acknowledged = { ...checkout.blockerAlert!, acknowledgedAt: Date.now() }
			await db
				.update(tasks)
				.set({ automatic_delivery: { ...checkout, blockerAlert: acknowledged } })
				.where(eq(tasks.id, f.taskId))
			await observePublication(f)
			const { action } = await f.heartbeat(true, true)
			expect(action?.kind).toBe('inspect')
			expect(await f.completeAction(action!.leaseId, [...heads], error)).toEqual({ accepted: true })
			expect(await f.state()).toMatchObject({
				phase: 'attention',
				mergedPublicationRecovery: true,
				attention: expect.stringContaining(reason),
				recoveryAttempts: 1,
				passes: 0,
				heads: [mergedHead],
			})
			const sameCheckoutBlocker = error === DELIVERY_CHECKOUT_BLOCKER
			expect((await f.state()).blockerAlert).toEqual(sameCheckoutBlocker ? acknowledged : undefined)
			await observePublication(f)
			expect((await f.state()).phase).toBe('attention')
			expect((await f.heartbeat(true, true)).action).toBeNull()
			expect(f.sends).toHaveLength(sameCheckoutBlocker ? 1 : 2)
			if (!sameCheckoutBlocker) {
				const alert = (await f.state()).blockerAlert
				expect(alert?.id).not.toBe(acknowledged.id)
				expect(alert?.acknowledgedAt).toBeUndefined()
				expect(alert?.slack).toMatchObject(confirmed)
			}
		},
	)

	it('rejects inspection completion under a new owner hold and surfaces a lost writer after the hold clears', async () => {
		const f = await alertFixture()
		await exhaustPublicationCheckout(f)
		await observePublication(f)
		const { action } = await f.heartbeat(true, true)
		expect(action?.kind).toBe('inspect')
		const attention = {
			id: uuidv7(),
			revision: 1,
			authorizedBy: 'owner',
			openedAt: Date.now(),
			updatedAt: Date.now(),
			kind: 'owner_input' as const,
			reason: 'Confirm remaining acceptance.',
			responsible: 'Task owner',
			nextAction: 'Verify the trial.',
		}
		await db.update(tasks).set({ task_attention: attention }).where(eq(tasks.id, f.taskId))
		expect(await f.completeObservedMerge(action!.leaseId)).toEqual({ accepted: false })
		expect((await f.heartbeat(true, true)).action).toBeNull()
		expect(await f.state()).toMatchObject({ phase: 'inspect', passes: 0, reviews: [] })

		await db
			.update(tasks)
			.set({ task_attention: { ...attention, resolvedAt: Date.now() } })
			.where(eq(tasks.id, f.taskId))
		await db
			.update(sessions)
			.set({ status: 'lost' })
			.where(eq(sessions.id, (await f.state()).deliverySessionIds.at(-1)!))
		expect((await f.heartbeat(true, true)).action).toBeNull()
		expect(await f.state()).toMatchObject({
			phase: 'attention',
			attention: expect.stringContaining('writer whose state is unknown'),
			passes: 0,
			reviews: [],
		})
	})

	async function launchAttentionRecovery(
		effortLevels: string[],
		humanCheckpointsSatisfied = true,
		findings: DeliveryReview['findings'] = [],
	) {
		const diagnosisHost = uuidv7()
		const f = await fixture('pr-only', diagnosisHost)
		await db
			.update(sessions)
			.set({ coding_agent: 'codelayer', provider: 'codex', model: 'gpt-6.1-sol' })
			.where(eq(sessions.id, f.source.id))
		await db.insert(onlineHosts).values({
			host_id: diagnosisHost,
			organization_id: organizationId,
			user_id: 'owner',
			supported_models: {
				probedAt: Date.now(),
				anthropic: { status: 'unavailable', reason: 'Test host has only Codex', models: [] },
				codex: {
					status: 'ok',
					models: [
						{
							provider: 'codex',
							value: DELIVERY_DIAGNOSIS_MODEL,
							label: 'GPT-6.2 Sol',
							isDefault: false,
							hidden: false,
							effortLevels,
							supportsFastMode: false,
							supportsAutoMode: false,
						},
					],
				},
			},
		})
		await f.reachReview()
		await f.review({
			verdict: 'uncertain',
			humanCheckpointsSatisfied,
			findings,
			evidence: 'The review result is absent from the expected PR revision.',
		})
		await f.idle()
		expect(await f.claim()).toBeNull()
		const recoveryId = (await f.state()).managedSessionId!
		const [recovery] = await db.select().from(sessions).where(eq(sessions.id, recoveryId))
		return { ...f, diagnosisHost, recovery: recovery! }
	}

	it('uses one Sol high diagnostic for unclear recovery and accepts only its bounded owner-host artifact', async () => {
		const f = await launchAttentionRecovery(['medium', 'high'])
		expect(f.recovery).toMatchObject({
			id: (await f.state()).managedSessionId,
			host_id: f.diagnosisHost,
			model: DELIVERY_DIAGNOSIS_MODEL,
			effort: 'high',
			permissions_mode: 'default',
			labels: expect.arrayContaining([{ name: DELIVERY_DIAGNOSIS_LABEL, title: 'Read-only blocker diagnosis' }]),
		})
		expect(f.recovery.prompt).toContain('The review result is absent from the expected PR revision.')
		await db.update(sessions).set({ status: 'running' }).where(eq(sessions.id, f.recovery.id))
		const context = createMockDaemonContext({
			auth: createMockDaemonAuth({ userId: 'owner', organizationId, hostId: f.diagnosisHost }),
			services: { db, dbReadReplica: db },
		})
		const wrongHost = createMockDaemonContext({
			auth: createMockDaemonAuth({ userId: 'owner', organizationId, hostId: uuidv7() }),
			services: { db, dbReadReplica: db },
		})
		const diagnosis = { reason: 'Review evidence is missing.', nextAction: 'Check the current PR review.' }
		const input = {
			taskId: f.taskId,
			sessionId: f.recovery.id,
			fileName: `delivery-diagnosis-${f.recovery.id}.json`,
			content: JSON.stringify(diagnosis),
		}
		await expect(call(upsertArtifactProcedure, input, { context: wrongHost })).rejects.toMatchObject({
			code: 'FORBIDDEN',
		})
		await expect(
			call(
				upsertArtifactProcedure,
				{ ...input, content: JSON.stringify({ ...diagnosis, reason: 'Line 1\nLine 2' }) },
				{ context },
			),
		).rejects.toMatchObject({ code: 'BAD_REQUEST' })
		const prior = await f.state()
		await call(upsertArtifactProcedure, input, { context })
		await call(upsertArtifactProcedure, input, { context })
		expect(await f.state()).toMatchObject({
			phase: 'attention',
			passes: prior.passes,
			recoveryAttempts: 1,
			attention: prior.attention,
			attentionDiagnosis: diagnosis,
		})
		await expect(
			call(
				upsertArtifactProcedure,
				{ ...input, content: JSON.stringify({ ...diagnosis, reason: 'Replacement.' }) },
				{ context },
			),
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('keeps ordinary recovery for known human gates, recorded findings, and hosts without Sol high', async () => {
		for (const [levels, checkpoint, findings] of [
			[['medium', 'high'], false, []],
			[['medium'], true, []],
			[
				['medium', 'high'],
				true,
				[{ priority: 'P1', related: true, verified: true, detail: 'Known test failure' }],
			],
		] as const) {
			const f = await launchAttentionRecovery([...levels], checkpoint, [...findings])
			expect(f.recovery).toMatchObject({ model: 'gpt-6.1-sol', effort: null })
			expect(f.recovery.labels?.some((label) => label.name === DELIVERY_DIAGNOSIS_LABEL)).toBe(false)
			expect((await f.state()).recoveryAttempts).toBe(1)
		}
	})

	it('marks the reviewed head ready with passing local checks and partial Actions billing coverage', async () => {
		const f = await fixture('pr-only')
		await f.reachReview()
		const evidence = [
			'Actions run 123: Windows test and release build did not start due to a confirmed spending limit.',
			`Exact head ${head.sha} on macOS arm64: bun run typecheck and bun run test passed.`,
			'Skipped Windows packaging: the command requires Windows.',
		].join('\n')
		expect(await f.review({ automaticMergeAllowed: false, evidence })).toBe(true)
		await f.idle()
		const refresh = await f.claim(false, true)
		expect(refresh?.kind).toBe('inspect')
		await f.complete(refresh!.leaseId)

		const ready = await f.state()
		const review = ready.reviews.at(-1)
		expect(review).toMatchObject({ verdict: 'clean', source: 'local-qa', heads: [head], evidence })
		expect(review?.githubCheckBlockers).toBeUndefined()
		expect(ready).toMatchObject({ attention: null, passes: 1, recoveryAttempts: 0 })
		expect(ready.manualMergeNotice).toMatchObject({ reviewSessionId: review?.sessionId })
		expect(await f.claim(false, true)).toMatchObject({ kind: 'inspect' })
	})

	it('alerts on the exact manual-merge head after 24 hours and stops after merge', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await f.reachReview()
		await f.review({ automaticMergeAllowed: false })
		await f.idle()
		const refresh = async (heads = [head]) => {
			const { action } = await f.heartbeat()
			expect(action?.kind).toBe('inspect')
			await f.completeAction(action!.leaseId, heads)
		}
		await refresh()
		const ready = await f.state()
		expect(ready.manualMergeNotice).toMatchObject({ reviewSessionId: ready.reviews.at(-1)?.sessionId })
		expect(f.sends).toHaveLength(0)
		const readyAt = Date.now() - 24 * 60 * 60_000 - 1
		await db
			.update(tasks)
			.set({
				automatic_delivery: {
					...ready,
					manualMergeNotice: { ...ready.manualMergeNotice!, readyAt },
				},
			})
			.where(eq(tasks.id, f.taskId))
		await refresh()
		await refresh()
		expect(f.sends).toHaveLength(1)
		expect((await f.state()).manualMergeNotice?.blockerAlert?.slack).toMatchObject(confirmed)
		expect((await f.notices()).at(-1)?.content).toContain('Check any remaining merge requirements on GitHub.')
		await refresh([mergedHead])
		expect((await f.state()).phase).toBe('archive')
		expect(f.sends).toHaveLength(1)
	})

	it('reminds once per 24 hours after recovery ends and stops after the owner acknowledges the exact blocker', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await f.reachReview()
		await f.review({ verdict: 'blocked', humanCheckpointsSatisfied: false })
		await f.idle()
		await f.heartbeat()
		await f.idle()
		await f.heartbeat()
		const exhausted = await f.state()
		const original = exhausted.blockerAlert!
		expect(original).toMatchObject({
			exhaustedAt: expect.any(Number),
			slack: confirmed,
			origin: { status: 'delivered' },
		})

		await f.heartbeat()
		expect(f.sends).toHaveLength(1)
		const day = 24 * 60 * 60_000
		await db
			.update(tasks)
			.set({
				automatic_delivery: { ...exhausted, blockerAlert: { ...original, exhaustedAt: Date.now() - day - 1 } },
			})
			.where(eq(tasks.id, f.taskId))
		await makeObservationDue(f)
		const { action } = await f.heartbeat(true)
		expect(action?.kind).toBe('observe')
		expect(f.sends).toHaveLength(1)
		expect(await f.completeObservedMerge(action!.leaseId)).toEqual({ accepted: true })
		await f.heartbeat()
		const reminded = await f.state()
		expect(reminded.blockerAlert).toMatchObject({
			id: original.id,
			slack: original.slack,
			origin: original.origin,
			reminder: { slack: confirmed, origin: { status: 'delivered' } },
		})
		expect(reminded.blockerAlert?.reminder?.id).not.toBe(original.id)
		expect(reminded.recoveryAttempts).toBe(1)
		expect(f.sends).toHaveLength(2)
		expect((await f.notices()).map((notice) => notice.content).join('\n')).toContain(
			'Still needs attention after 24 hours. PR merged on GitHub. Verify remaining acceptance',
		)

		const ackContext = {
			context: createMockApiContext({
				auth: createMockApiAuth({ organizationId, userId: 'owner' }),
				services: { db, dbReadReplica: db },
			}),
		}
		expect(
			await call(acknowledgeDeliveryBlockerProcedure, { taskId: f.taskId, alertId: uuidv7() }, ackContext),
		).toEqual({ acknowledged: false })
		expect(
			await call(acknowledgeDeliveryBlockerProcedure, { taskId: f.taskId, alertId: original.id }, ackContext),
		).toEqual({ acknowledged: true })

		const acknowledged = await f.state()
		await db
			.update(tasks)
			.set({
				automatic_delivery: {
					...acknowledged,
					blockerAlert: {
						...acknowledged.blockerAlert!,
						reminder: { ...acknowledged.blockerAlert!.reminder!, reservedAt: Date.now() - day - 1 },
					},
				},
			})
			.where(eq(tasks.id, f.taskId))
		await f.heartbeat()
		expect(f.sends).toHaveLength(2)
		expect(await f.notices()).toHaveLength(2)
		expect((await f.state()).phase).toBe('attention')
	})

	it('observes a manual merge after Main recovery while keeping the Meetily acceptance gate and confirmed alerts', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await f.reachReview()
		await f.review({ verdict: 'blocked', humanCheckpointsSatisfied: false })
		await f.idle()
		expect((await f.heartbeat()).action).toBeNull()
		expect((await f.state()).recoveryAttempts).toBe(1)

		await f.idle()
		expect((await f.heartbeat()).action).toBeNull()
		const before = await f.state()
		const [notice] = await f.notices()
		expect(before).toMatchObject({
			phase: 'attention',
			managedSessionId: null,
			attention: expect.stringContaining('No further automatic recovery'),
			blockerAlert: { slack: confirmed, origin: { status: 'delivered', receipt: notice?.id } },
		})

		await makeObservationDue(f)
		expect((await f.heartbeat()).action).toBeNull()
		const { action } = await f.heartbeat(true, true)
		expect(action).toMatchObject({ kind: 'observe', targets: [target], heads: [head] })
		expect((await f.heartbeat(true)).action).toBeNull()
		const merged = { ...head, merged: true, draft: false }
		expect(await f.complete(action!.leaseId, [merged])).toBe(true)
		const result = await f.state()
		expect(result).toMatchObject({
			phase: 'attention',
			passes: before.passes,
			recoveryAttempts: 1,
			attention: before.attention,
			blockerAlert: before.blockerAlert,
			reviews: before.reviews,
			deliverySessionIds: before.deliverySessionIds,
			heads: before.heads,
			attentionObservation: { checkedAt: expect.any(Number), heads: [merged] },
		})
		const [task] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		expect(task?.archived).toBe(false)
		const taskSessions = await db.select().from(sessions).where(eq(sessions.task_id, f.taskId))
		expect(describeBoardTask({ automatic_delivery: result }, taskSessions)).toMatchObject({
			columnId: 'in-review',
			delivery: {
				status: 'blocked',
				reason: expect.stringContaining('Verify remaining acceptance'),
				alert: { slack: 'delivered', origin: 'delivered' },
			},
		})

		await makeObservationDue(f)
		const [beforeFailedCheck] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		const check = (await f.heartbeat(true)).action
		expect(check?.kind).toBe('observe')
		expect(await f.complete(check!.leaseId, [], 'GitHub unavailable')).toBe(true)
		expect((await f.state()).attentionObservation).toEqual(result.attentionObservation)
		const [afterFailedCheck] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		expect(afterFailedCheck?.updated_at).toBe(beforeFailedCheck?.updated_at)

		await makeObservationDue(f)
		const [beforeUnchangedCheck] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		const unchanged = (await f.heartbeat(true)).action
		expect(unchanged?.kind).toBe('observe')
		expect(await f.complete(unchanged!.leaseId, [merged])).toBe(true)
		const [afterUnchangedCheck] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		expect(afterUnchangedCheck?.updated_at).toBe(beforeUnchangedCheck?.updated_at)
		const observation = (await f.state()).attentionObservation
		expect(observation?.checkedAt).toBeGreaterThanOrEqual(result.attentionObservation!.checkedAt)
		expect(observation?.changedAt).toBe(result.attentionObservation?.changedAt)
		expect(f.sends).toHaveLength(1)
		expect(await f.notices()).toHaveLength(1)
	})

	async function offerManualCompletion() {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await f.reachReview()
		await f.review({ verdict: 'blocked', optionalTestGaps: ['Optional Windows smoke test pending'] })
		await f.idle()
		await f.heartbeat()
		await f.idle()
		await f.heartbeat()
		await makeObservationDue(f)
		const observation = (await f.heartbeat(true)).action
		expect(observation?.kind).toBe('observe')
		expect(await f.completeObservedMerge(observation!.leaseId)).toEqual({ accepted: true })
		const offer = (await f.state()).manualMergeOffer
		expect(offer).toBeDefined()
		const decide = (
			choice: { action: 'complete'; rationale: string } | { action: 'keep-open' },
			userId = 'owner',
			decisionId = uuidv7(),
		) =>
			call(
				decideManualMergeProcedure,
				{ taskId: f.taskId, offerId: offer!.id, decisionId, choice },
				{
					context: createMockApiContext({
						auth: createMockApiAuth({ organizationId, userId }),
						services: { db, dbReadReplica: db },
					}),
				},
			)
		return { ...f, offer: offer!, decide }
	}

	it('notifies once and archives only after freshly verifying the exact merged PR selected by its owner', async () => {
		const f = await offerManualCompletion()
		const notifications = () => f.sends.filter((send) => send.manualMergeOfferId)
		expect(notifications()).toEqual([
			expect.objectContaining({
				manualMergeOfferId: f.offer.id,
				reason: 'PR #12 merged. One test gap remains.',
			}),
		])
		await f.heartbeat(true)
		expect(notifications()).toHaveLength(1)
		expect((await f.state()).manualMergeOffer?.blockerAlert?.slack).toMatchObject(confirmed)
		await expect(f.decide({ action: 'keep-open' }, 'other')).rejects.toMatchObject({ code: 'FORBIDDEN' })
		const action = { action: 'complete', rationale: 'Windows coverage will follow.' } as const
		const decisionId = uuidv7()
		expect(await f.decide(action, 'owner', decisionId)).toMatchObject({ decision: { status: 'verifying' } })
		expect((await f.state()).phase).toBe('attention')
		const check = (await f.heartbeat(true)).action
		expect(check).toMatchObject({ kind: 'observe', heads: [head] })
		expect(await f.completeObservedMerge(check!.leaseId)).toEqual({ accepted: true })
		expect(await f.decide(action, 'owner', decisionId)).toMatchObject({
			decision: {
				status: 'completed',
				ownerId: 'owner',
				heads: [mergedHead],
				verifiedAt: expect.any(Number),
				rationale: action.rationale,
				gaps: ['Optional Windows smoke test pending'],
			},
		})
		const [row] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		expect(row?.archived).toBe(true)
		expect((await f.state()).reviews.at(-1)?.optionalTestGaps).toEqual(['Optional Windows smoke test pending'])
		expect(notifications()).toHaveLength(1)
	})

	it('keeps a manual-merge task open when the owner declines or the exact verified head changes', async () => {
		const f = await offerManualCompletion()
		expect(await f.decide({ action: 'keep-open' })).toMatchObject({ decision: { status: 'kept-open' } })
		expect((await f.state()).phase).toBe('attention')
		await f.decide({ action: 'complete', rationale: 'Defer optional check.' })
		const check = (await f.heartbeat(true)).action
		expect(check?.kind).toBe('observe')
		expect(await f.completeAction(check!.leaseId, [{ ...mergedHead, sha: 'b'.repeat(40) }])).toEqual({
			accepted: true,
		})
		expect((await f.state()).manualMergeCompletion?.status).toBe('failed')
		const [row] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		expect(row?.archived).toBe(false)
	})

	it('keeps the task open when an approval arrives during fresh merge verification', async () => {
		const f = await offerManualCompletion()
		await f.decide({ action: 'complete', rationale: 'Defer optional check.' })
		const check = (await f.heartbeat(true)).action
		expect(check?.kind).toBe('observe')
		await db.insert(approvals).values({
			task_id: f.taskId,
			session_id: f.source.id,
			organization_id: organizationId,
			user_id: 'owner',
			resource_owner_user_id: 'owner',
			host_id: f.source.host_id,
			status: 'pending',
		})
		expect(await f.completeObservedMerge(check!.leaseId)).toEqual({ accepted: true })
		expect((await f.state()).manualMergeCompletion?.status).toBe('failed')
		const [row] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
		expect(row?.archived).toBe(false)
	})

	it('rejects the owner’s previously offered decision after the task changes', async () => {
		const f = await offerManualCompletion()
		await db.update(tasks).set({ ticket_description: 'Updated acceptance criteria' }).where(eq(tasks.id, f.taskId))
		await expect(f.decide({ action: 'complete', rationale: 'Defer optional check.' })).rejects.toMatchObject({
			code: 'CONFLICT',
		})
	})

	it('rejects an expired or superseded observation and fences changes to the task', async () => {
		const f = await fixture()
		await db
			.update(tasks)
			.set({
				automatic_delivery: {
					...(await f.state()),
					phase: 'attention',
					attention: 'Recovery exhausted.',
					recoveryAttempts: 1,
					passes: 3,
					heads: [head],
					managedAt: 0,
				},
			})
			.where(eq(tasks.id, f.taskId))
		const first = await f.claim(true)
		expect(first?.kind).toBe('observe')
		const leased = await f.state()
		await db
			.update(tasks)
			.set({ automatic_delivery: { ...leased, managedAt: 0, lease: { ...leased.lease!, expiresAt: 0 } } })
			.where(eq(tasks.id, f.taskId))
		const merged = { ...head, merged: true, draft: false }
		expect(await f.complete(first!.leaseId, [merged])).toBe(false)

		const second = await f.claim(true)
		expect(second?.kind).toBe('observe')
		expect(second?.leaseId).not.toBe(first?.leaseId)
		expect(await f.complete(first!.leaseId, [merged])).toBe(false)
		await db.update(tasks).set({ ticket_description: 'A different acceptance gate.' }).where(eq(tasks.id, f.taskId))
		expect(await f.complete(second!.leaseId, [merged])).toBe(false)
		expect(await f.state()).toMatchObject({ phase: 'attention', passes: 3, recoveryAttempts: 1 })
		expect((await f.state()).attentionObservation).toBeUndefined()
	})

	it('confirms Slack and retains the unavailable external origin gap', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId })
		await f.block()
		await f.heartbeat()
		expect((await f.state()).blockerAlert).toMatchObject({ slack: confirmed, origin: { status: 'unavailable' } })
		expect(await f.notices()).toHaveLength(0)
	})

	it('keeps the valid Slack route when the requested conversation belongs to a different task', async () => {
		const f = await alertFixture()
		const unrelated = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: unrelated.origin })
		await f.block()
		await f.heartbeat()
		expect((await f.state()).blockerAlert).toMatchObject({
			slack: confirmed,
			origin: { status: 'unavailable' },
		})
		expect(await unrelated.notices()).toHaveLength(0)
	})

	it('keeps the valid native origin when the requested Slack automation is unavailable', async () => {
		const f = await alertFixture()
		await db
			.update(slackNotificationAutomations)
			.set({ enabled: false })
			.where(eq(slackNotificationAutomations.id, f.slackAutomationId))
		await expect(f.configure({ slackAutomationId: f.slackAutomationId })).rejects.toMatchObject({
			code: 'FORBIDDEN',
		})
		expect(await f.configure({})).toMatchObject({ delivery: { alertRoutes: {} } })
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await f.block()
		await f.heartbeat()
		expect((await f.state()).blockerAlert).toMatchObject({
			slack: { status: 'unavailable' },
			origin: { status: 'delivered' },
		})
		expect(f.sends).toHaveLength(0)
		expect(await f.notices()).toHaveLength(1)
	})

	it('rejects Slack channel drift while confirming the authorized native origin', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await db
			.update(slackNotificationAutomations)
			.set({ channel_id: 'C_DIFFERENT' })
			.where(eq(slackNotificationAutomations.id, f.slackAutomationId))
		await f.block()
		await f.heartbeat()
		expect((await f.state()).blockerAlert).toMatchObject({
			slack: { status: 'unavailable' },
			origin: { status: 'delivered' },
		})
		expect(f.sends).toHaveLength(0)
		expect(await f.notices()).toHaveLength(1)
	})

	for (const status of ['failed', 'unknown'] as const) {
		it(`retains the ${status} Slack result and confirms the independently delivered native event`, async () => {
			const f = await alertFixture(async () => ({ status }))
			await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
			await f.block()
			await f.heartbeat()
			await f.heartbeat()
			expect((await f.state()).blockerAlert).toMatchObject({ slack: { status }, origin: { status: 'delivered' } })
			expect(f.sends).toHaveLength(1)
			expect(await f.notices()).toHaveLength(1)
		})
	}

	it('shares one Slack receipt when a task thread is bound for both routes, including late binding', async () => {
		for (const late of [false, true]) {
			const f = await alertFixture()
			const origin = await f.thread()
			await f.configure({ slackAutomationId: f.slackAutomationId, origin: late ? undefined : origin })
			await f.block()
			await f.heartbeat()
			if (late) {
				await f.configure({ slackAutomationId: f.slackAutomationId, origin })
				await f.heartbeat()
			}
			expect(f.sends).toHaveLength(1)
			expect(f.sends[0]?.threadTs).toBe('1710000000.000001')
			expect((await f.state()).blockerAlert).toMatchObject({ slack: confirmed, origin: confirmed })
		}
	})

	it('confirms a matching origin bound while its Slack post is already in flight', async () => {
		const started = Promise.withResolvers<void>()
		const provider = Promise.withResolvers<DeliveryAlertReceipt>()
		const f = await alertFixture(() => {
			started.resolve()
			return provider.promise
		})
		const origin = await f.thread()
		await f.configure({ slackAutomationId: f.slackAutomationId })
		await f.block()
		const posting = f.heartbeat()
		try {
			await Promise.race([
				started.promise,
				posting.then(() => {
					throw new Error('Expected pending Slack post')
				}),
			])
			await f.configure({ slackAutomationId: f.slackAutomationId, origin })
			await f.heartbeat()
			expect((await f.state()).blockerAlert).toMatchObject({
				slack: { status: 'unknown' },
				origin: { status: 'unknown' },
			})
		} finally {
			provider.resolve(confirmed)
			await posting
		}
		expect(f.sends).toHaveLength(1)
		expect((await f.state()).blockerAlert).toMatchObject({ slack: confirmed, origin: confirmed })
	})

	it('keeps Describe PR on the task through queued, blocked, resumed, and verification states', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		expect(await f.claim()).toBeNull()
		const initial = await f.state()
		expect(initial.phase).toBe('pr')
		expect(initial.managedSessionId).not.toBe(f.source.id)
		const describe = async () =>
			describeBoardTask(
				{ automatic_delivery: await f.state() },
				await db.select().from(sessions).where(eq(sessions.task_id, f.taskId)),
			)
		expect(await describe()).toMatchObject({ columnId: 'implementation', delivery: { status: 'queued' } })
		const status = (status: typeof sessions.$inferSelect.status) =>
			db.update(sessions).set({ status }).where(eq(sessions.id, initial.managedSessionId!))
		await status('needs_approval')
		await f.heartbeat()
		expect(await describe()).toMatchObject({
			columnId: 'implementation',
			delivery: { status: 'blocked', alert: { slack: 'delivered', origin: 'delivered' } },
		})
		expect((await f.state()).phase).toBe('pr')
		await status('running')
		await f.heartbeat()
		expect(await describe()).toMatchObject({ columnId: 'implementation', delivery: { status: 'running' } })
		await status('ready_for_input')
		const next = await f.claim()
		expect(next?.kind).toBe('inspect')
		await f.complete(next!.leaseId, [], 'Missing verified pull request.')
		expect(await describe()).toMatchObject({
			columnId: 'implementation',
			delivery: { status: 'blocked', reason: expect.stringContaining('Missing verified pull request.') },
		})
	})

	it('sends fresh alerts when a delivered Describe PR hold becomes a terminal blocker', async () => {
		const f = await alertFixture()
		await f.configure({ slackAutomationId: f.slackAutomationId, origin: f.origin })
		await f.claim()
		const sessionId = (await f.state()).managedSessionId!
		await db.update(sessions).set({ status: 'waiting_for_usage_limit' }).where(eq(sessions.id, sessionId))
		await f.heartbeat()
		const held = (await f.state()).blockerAlert
		expect(held).toMatchObject({ slack: confirmed, origin: { status: 'delivered' } })
		await db.update(sessions).set({ status: 'failed' }).where(eq(sessions.id, sessionId))
		await f.heartbeat()
		const terminal = await f.state()
		expect(terminal.attention).toContain('Describe PR stopped')
		expect(terminal.blockerAlert).toMatchObject({ slack: confirmed, origin: { status: 'delivered' } })
		expect(terminal.blockerAlert?.id).not.toBe(held?.id)
		expect(f.sends).toHaveLength(2)
		expect(await f.notices()).toHaveLength(2)
	})

	for (const repair of [false, true]) {
		it.effect(`verifies archive-only work without reopening a merged branch (repair=${repair})`, () =>
			Effect.promise(async () => {
				const f = await fixture('archive-only')
				const inspect = await f.claim()
				expect(inspect?.kind).toBe('inspect')
				await f.complete(inspect!.leaseId, [{ ...head, merged: true }])
				await f.review(
					repair
						? {
								verdict: 'repair',
								findings: [
									{
										priority: 'P2',
										verified: true,
										related: true,
										detail: 'Already merged defect requires follow-up',
									},
								],
							}
						: {},
				)
				if (repair) {
					expect((await f.state()).phase).toBe('attention')
					expect((await f.state()).attention).toContain('already merged')
				} else {
					await f.idle()
					const refresh = await f.claim()
					await f.complete(refresh!.leaseId, [{ ...head, merged: true }])
					const archive = await f.claim()
					expect(archive?.kind).toBe('archive')
					await f.complete(archive!.leaseId, [{ ...head, merged: true }])
					expect((await f.state()).phase).toBe('archived')
				}
			}),
		)
	}

	it.effect('provides later human merge limits to independent QA', () =>
		Effect.promise(async () => {
			const f = await fixture()
			const [instruction] = await db
				.insert(conversationEvents)
				.values({
					session_id: f.source.id,
					task_id: f.taskId,
					organization_id: organizationId,
					resource_owner_user_id: 'owner',
					user_id: 'owner',
					role: 'user',
					event_type: 'message',
					content: 'Human instruction: manual merge is required for this task.',
				})
				.returning({ createdAt: conversationEvents.created_at })
			await f.report(prHandoff, 'assistant', Number(instruction!.createdAt) + 1)
			await f.reachReview()
			const state = await f.state()
			const [reviewer] = await db.select().from(sessions).where(eq(sessions.id, state.managedSessionId!))
			expect(reviewer?.prompt).toContain('Verify each PR’s actual base repository and branch.')
			expect(reviewer?.prompt).toContain('inspect the run or check annotations for the exact PR head')
			expect(reviewer?.prompt).toContain('Do not wait for hosted CI to recover')
			expect(reviewer?.prompt).toContain(
				'return a clean review and treat skipped platform and hosted-only coverage as gaps',
			)
			expect(reviewer?.prompt).toContain('Exclude jobs that never started due to confirmed billing')
			expect(reviewer?.prompt).toContain('gates merge separately from technical PR readiness')
			expect(reviewer?.prompt).toContain(
				'For a PR into a fork, verify whether the fork or project has adopted those instructions',
			)
			expect(reviewer?.prompt).toContain('Human instruction: manual merge is required for this task.')
			await f.review({ automaticMergeAllowed: false })
			expect((await f.state()).phase).toBe('attention')
		}),
	)

	it.effect('services other tasks before returning to a just-serviced delivery', () =>
		Effect.promise(async () => {
			const isolatedHost = uuidv7()
			const f = await fixture('merge', isolatedHost)
			const g = await fixture('merge', isolatedHost)
			for (const [entry, age] of [
				[f, 2_000],
				[g, 1_000],
			] as const) {
				await entry.reachReview()
				await entry.review()
				await entry.idle()
				const state = await entry.state()
				state.managedAt -= age
				await db.update(tasks).set({ automatic_delivery: state }).where(eq(tasks.id, entry.taskId))
			}
			const context = createMockDaemonContext({
				auth: createMockDaemonAuth({ userId: 'owner', organizationId, hostId: isolatedHost }),
				services: { db, dbReadReplica: db },
			})
			const first = await call(claimDeliveryProcedure, {}, { context })
			expect(first.action?.taskId).toBe(f.taskId)
			await f.complete(first.action!.leaseId, [{ ...head, merged: true }])
			const next = await call(claimDeliveryProcedure, {}, { context })
			expect(next.action?.taskId).toBe(g.taskId)
		}),
	)

	it.effect('accepts exact-head review through daemon artifact sync without an owner CLI login', () =>
		Effect.promise(async () => {
			const f = await fixture()
			await f.reachReview()
			const state = await f.state()
			const sessionId = state.managedSessionId!
			await db.update(sessions).set({ status: 'running' }).where(eq(sessions.id, sessionId))
			const review: DeliveryReview = {
				sessionId,
				source: 'local-qa',
				verdict: 'clean',
				automaticMergeAllowed: true,
				humanCheckpointsSatisfied: true,
				heads: state.heads,
				findings: [],
				evidence: 'Independent exact-head QA',
			}
			const input = {
				taskId: f.taskId,
				sessionId,
				fileName: `delivery-review-${sessionId}.json`,
				content: JSON.stringify(review),
				operationType: 'Write' as const,
				operationContents: {},
			}
			const context = createMockDaemonContext({
				auth: createMockDaemonAuth({ userId: 'owner', organizationId, hostId }),
				services: { db, dbReadReplica: db },
			})
			await expect(call(upsertArtifactProcedure, { ...input, content: '{' }, { context })).rejects.toMatchObject({
				code: 'BAD_REQUEST',
			})
			const wrongHost = createMockDaemonContext({
				auth: createMockDaemonAuth({ userId: 'owner', organizationId, hostId: uuidv7() }),
				services: { db, dbReadReplica: db },
			})
			await expect(call(upsertArtifactProcedure, input, { context: wrongHost })).rejects.toMatchObject({
				code: 'FORBIDDEN',
			})
			await call(upsertArtifactProcedure, input, { context })
			await call(upsertArtifactProcedure, input, { context })
			const result = await f.state()
			expect(result.phase).toBe('inspect')
			expect(result.reviews).toHaveLength(1)
			expect(result.reviews[0]?.sessionId).toBe(sessionId)
		}),
	)

	it.effect('continues without browser, reserves once across callbacks, and archives using stock semantics', () =>
		Effect.promise(async () => {
			const f = await fixture()
			await Promise.all(Array.from({ length: 5 }, () => f.claim()))
			expect((await f.state()).deliverySessionIds).toHaveLength(1)
			await f.idle()
			const actions = await Promise.all(Array.from({ length: 5 }, () => f.claim()))
			expect(actions.filter(Boolean)).toHaveLength(1)
			const inspect = actions.find(Boolean)!
			await f.complete(inspect.leaseId)
			expect(await f.review()).toBe(true)
			await f.idle()
			const refreshed = await f.claim()
			expect(refreshed?.kind).toBe('inspect')
			await f.complete(refreshed!.leaseId)
			const merge = await f.claim()
			expect(merge?.kind).toBe('merge')
			expect(await f.claim()).toBeNull()
			await f.complete(merge!.leaseId, [{ ...head, merged: true }])
			const archive = await f.claim()
			expect(archive?.kind).toBe('archive')
			await f.complete(archive!.leaseId, [{ ...head, merged: true }])
			const [task] = await db.select().from(tasks).where(eq(tasks.id, f.taskId))
			expect(task?.archived).toBe(true)
			expect(await db.select().from(sessions).where(eq(sessions.task_id, f.taskId))).toEqual(
				expect.arrayContaining([expect.objectContaining({ id: f.source.id, archived: true })]),
			)
			expect(await f.claim()).toBeNull()
		}),
	)

	it.effect('repairs verified findings and stops permanently at three review passes', () =>
		Effect.promise(async () => {
			const f = await fixture()
			await f.reachReview()
			for (let pass = 1; pass <= 3; pass++) {
				expect((await f.state()).passes).toBe(pass)
				await f.review({
					verdict: 'repair',
					findings: [{ priority: 'P2', verified: true, related: true, detail: 'Reproduced defect' }],
				})
				await f.idle()
				await f.claim()
				if (pass < 3) {
					expect((await f.state()).phase).toBe('repair')
					await f.idle()
					const inspect = await f.claim()
					await f.complete(inspect!.leaseId, [{ ...head, sha: String(pass).repeat(40) }])
				}
			}
			expect((await f.state()).phase).toBe('attention')
			expect((await f.state()).recoveryAttempts).toBe(1)
			await f.idle()
			await f.claim()
			await f.claim()
			expect((await f.state()).passes).toBe(3)
			expect((await f.state()).recoveryAttempts).toBe(1)
		}),
	)

	for (const patch of [
		{ verdict: 'uncertain' as const },
		{ verdict: 'blocked' as const },
		{ automaticMergeAllowed: false },
		{ humanCheckpointsSatisfied: false },
	]) {
		it.effect(`fails closed for review ${JSON.stringify(patch)}`, () =>
			Effect.promise(async () => {
				const f = await fixture()
				await f.reachReview()
				await f.review(patch)
				expect((await f.state()).phase).toBe('attention')
			}),
		)
	}

	it.effect('does not merge PR-only tasks and requires all reviewed heads for archive', () =>
		Effect.promise(async () => {
			const f = await fixture('pr-only')
			await f.reachReview()
			await f.review({ automaticMergeAllowed: false })
			await f.idle()
			const inspect = await f.claim()
			expect(inspect?.kind).toBe('inspect')
			await f.complete(inspect!.leaseId, [{ ...head, merged: true }])
			const archive = await f.claim()
			expect(archive?.kind).toBe('archive')
			await f.complete(archive!.leaseId, [{ ...head, merged: false }])
			expect((await f.state()).phase).toBe('attention')
		}),
	)

	it.effect('does not repeat an uncertain merge after restart and expired lease', () =>
		Effect.promise(async () => {
			const f = await fixture()
			await f.reachReview()
			await f.review()
			await f.idle()
			const refresh = await f.claim()
			await f.complete(refresh!.leaseId)
			const merge = await f.claim()
			expect(merge?.kind).toBe('merge')
			const current = await f.state()
			current.lease!.expiresAt = 0
			await db.update(tasks).set({ automatic_delivery: current }).where(eq(tasks.id, f.taskId))
			expect(await f.claim()).toBeNull()
			expect((await f.state()).phase).toBe('attention')
		}),
	)

	it.effect('invalidates changed heads, newer sessions, and uncovered branches', () =>
		Effect.promise(async () => {
			const f = await fixture()
			await f.reachReview()
			expect(await f.review({ heads: [{ ...head, sha: 'b'.repeat(40) }] })).toBe(false)
			await f.review()
			await f.idle()
			await expect(f.locked((tx) => guardTaskDeliveryMutation(tx, f.taskId, organizationId))).rejects.toThrow(
				'Automatic delivery',
			)
			await db.insert(sessionRepositories).values({
				organization_id: organizationId,
				session_id: f.source.id,
				task_id: f.taskId,
				host_id: hostId,
				local_path: target.directory,
				repo_full_name: target.repository,
				branch: 'other-work',
			})
			expect(await f.claim()).toBeNull()
			expect((await f.state()).phase).toBe('attention')
			const g = await fixture()
			await g.reachReview()
			await g.review()
			await g.idle()
			await db.update(sessions).set({ num_events: 99 }).where(eq(sessions.id, g.source.id))
			expect(await g.claim()).toBeNull()
			expect((await g.state()).phase).toBe('attention')
		}),
	)

	it.effect('reports unavailable review and worker verification failures', () =>
		Effect.promise(async () => {
			const f = await fixture()
			await f.reachReview()
			await f.idle()
			await f.claim()
			expect((await f.state()).phase).toBe('attention')
			const g = await fixture()
			await g.claim()
			await g.idle()
			const action = await g.claim()
			await g.complete(action!.leaseId, [], 'GitHub unavailable')
			expect((await g.state()).attention).toContain('GitHub unavailable')
		}),
	)
})
