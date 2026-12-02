import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { repositoryNameFromIdentity } from '@humanlayer/schemas/effect/project-workspace'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { TriangleAlert } from 'lucide'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { readApi, readQueryClient } from '@/effect-ui/query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import {
	noTaskWorkspaceSetupSource,
	type TaskWorkspaceSetupSource,
	taskWorkspaceSetupSourceStream,
	taskWorkspaceSetupViewOf,
} from '@/hooks/live-queries/useTaskWorkspaceSetup.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { taskOf, taskRowStream, taskSessionsStream } from '@/minimalist/lib/data.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { ActionState, canRunAction, idleAction, RunAction, startedAction } from '@/minimalist/lib/use-action.ui'
import type { SetupRepository as Repository } from '@/minimalist/lib/workspace-setup.ui'
import {
	checkWorkspaceSetup,
	workspaceSetupOf,
	workspaceSetupQueryKey,
	workspaceSetupStream,
} from '@/minimalist/lib/workspace-setup.ui'

import { TaskWorkspaceSetup } from './TaskWorkspaceSetup.ui'

type Stage = Repository['status']['status']

const SKIPPABLE: readonly Stage[] = ['copying_files', 'running_setup_command']
/** Steps that fail on the project's repository or access to it, which a retry alone won't fix. */
const SOURCE: readonly Stage[] = ['cloning_source', 'refreshing_source', 'resolving_commit']

const CLONE_FAILURE = 'Could not switch to a managed clone. Try again.'
const RETRY_FAILURE = 'Could not retry setup. Refresh and try again.'
const SKIP_FAILURE = 'Could not skip this step. Refresh and try again.'

/** What the host is doing right now, as a short present-tense line. */
function stageLine(repository: Repository): string {
	const name = repositoryNameFromIdentity(repository.status.repositoryIdentity)
	switch (repository.status.status) {
		case 'setup_requested':
			return 'Waiting for the host'
		case 'checking_source':
			return `Finding ${name}`
		case 'cloning_source':
			return `Cloning ${name}`
		case 'refreshing_source':
			return `Fetching ${name}`
		case 'resolving_commit':
			return `Finding the base commit of ${name}`
		case 'materializing':
			return `Creating the worktree for ${name}`
		case 'publishing_branch':
			return `Creating the task branch in ${name}`
		case 'copying_files':
			return `Copying files into ${name}`
		case 'running_setup_command':
			return `Running ${repository.repository.setupCommand ?? 'the setup command'}`
		default:
			return `${name} is ready`
	}
}

/** The same step, as the thing that failed: "Could not fetch app". */
function failureLine(repository: Repository): string {
	const name = repositoryNameFromIdentity(repository.status.repositoryIdentity)
	switch (repository.status.error?.stage ?? repository.status.status) {
		case 'checking_source':
			return `Could not find ${name} on the host`
		case 'cloning_source':
			return `Could not clone ${name}`
		case 'refreshing_source':
			return `Could not fetch ${name}`
		case 'resolving_commit':
			return `Could not find the base branch of ${name}`
		case 'materializing':
			return `Could not create the worktree for ${name}`
		case 'publishing_branch':
			return `Could not create the task branch in ${name}`
		case 'copying_files':
			return `Could not copy files into ${name}`
		case 'running_setup_command':
			return 'The setup command failed'
		default:
			return `Could not set up ${name}`
	}
}

/** What the failed setup means for the task, and what the reader can do about it. */
function nextStepLine(about: {
	waitingForWorkspace: boolean
	missingCheckout: boolean
	owner: boolean
	source: boolean
	sourcePath?: string | null
}) {
	if (about.missingCheckout) {
		return `The checkout at ${about.sourcePath ?? 'the saved path'} is missing. The host can clone its own copy instead.`
	}
	const waiting = about.waitingForWorkspace ? 'The agent has not started. ' : ''
	if (!about.owner) {
		return about.waitingForWorkspace ? 'The agent has not started.' : null
	}
	if (about.source) {
		return `${waiting}Check the repository address and access in project settings, then retry.`
	}
	return `${waiting}Fix the problem below, then retry.`
}

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

const PROJECT_SETTINGS = { to: '/settings/projects' } as const

const GoToProjectSettings = Command.make('app/minimalist/GoToProjectSettings', {}, () =>
	navigate(PROJECT_SETTINGS).pipe(Effect.as(Component.noop)),
)

const CheckSetup = Command.make(
	'app/minimalist/CheckWorkspaceSetup',
	{ args: { taskId: Schema.String } },
	({ taskId }) => checkWorkspaceSetup(taskId).pipe(Effect.as(Component.noop)),
)

// The status as the hook returned it, besides `check` and `queryKey`.
type ProjectSetup = ReturnType<typeof workspaceSetupOf>

const ProjectWorkspaceSetupProps = Schema.Struct({ taskId: Schema.String, waitingForWorkspace: Schema.Boolean })
type ProjectWorkspaceSetupProps = typeof ProjectWorkspaceSetupProps.Type

const ProjectWorkspaceSetupMessage = UiSchema.TaggedEnum({
	ChangedSetup: { setup: opaque<ProjectSetup>() },
	ChangedUserId: { userId: Schema.UndefinedOr(Schema.String) },
	ClickedCheck: {},
	ClickedCloneInstead: {},
	ClickedRetry: {},
	ClickedSkip: {},
	ClickedProjectSettings: {},
	SettledAction: { ok: Schema.Boolean, failure: Schema.String },
})

const ProjectWorkspaceSetupModel = Schema.Struct({
	setup: opaque<ProjectSetup>(),
	userId: Schema.UndefinedOr(Schema.String),
	action: ActionState,
})

type ProjectUpdate = Component.Update<
	typeof ProjectWorkspaceSetupModel.Type,
	typeof ProjectWorkspaceSetupMessage.Type,
	never,
	ProjectWorkspaceSetupProps
>

// What every recovery call sends, from the failed repository's status.
const recoveryInput = (taskId: string, status: Repository['status']) => ({
	taskId,
	hostId: status.hostId,
	repositoryIdentity: status.repositoryIdentity,
	expectedUpdatedAt: status.updatedAt,
})

const refresh = (taskId: string) => readQueryClient().invalidateQueries({ queryKey: workspaceSetupQueryKey(taskId) })

// One recovery call at a time; its failure is the toast text.
const runRecovery = ($: ProjectUpdate, action: () => Promise<unknown>, failure: string) =>
	canRunAction($.model.action)
		? $.evolve({ action: startedAction }).run(
				RunAction.make({ action }).pipe(
					Command.map((ok) => ProjectWorkspaceSetupMessage.SettledAction({ ok, failure })),
				),
			)
		: $.model

const userIdStream = () =>
	browserAuthStream().pipe(
		Stream.map((auth) => auth.user?.id),
		Stream.changes,
	)

const noSetup: ProjectSetup = {
	failed: undefined,
	working: undefined,
	settled: false,
	unknown: false,
	checking: true,
}

/** Shows project workspace progress and recovery. */
const ProjectWorkspaceSetup = Html.component({
	name: 'ProjectWorkspaceSetup',
	props: ProjectWorkspaceSetupProps,
	model: ProjectWorkspaceSetupModel,
	message: ProjectWorkspaceSetupMessage,
	restore: false,
}).make({
	init: () => ({ setup: noSetup, userId: undefined, action: idleAction }),
	update: {
		ChangedSetup: ($, { setup }) => $.evolve({ setup }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ClickedCheck: ($) => $.run(CheckSetup.make({ taskId: $.props.taskId })),
		ClickedCloneInstead: ($) => {
			const { failed } = $.model.setup
			if (!failed) {
				return $.model
			}
			const { taskId } = $.props
			const input = recoveryInput(taskId, failed.status)
			return runRecovery(
				$,
				async () => {
					await readApi().client.projectWorkspaces.repositorySources.recover({
						...input,
						source: { kind: 'managed_clone' },
					})
					await refresh(taskId)
				},
				CLONE_FAILURE,
			)
		},
		ClickedRetry: ($) => {
			const { failed } = $.model.setup
			if (!failed) {
				return $.model
			}
			const { taskId } = $.props
			const input = recoveryInput(taskId, failed.status)
			return runRecovery(
				$,
				async () => {
					await readApi().client.projectWorkspaces.retryRepositorySetup(input)
					await refresh(taskId)
				},
				RETRY_FAILURE,
			)
		},
		ClickedSkip: ($) => {
			const { failed } = $.model.setup
			if (!failed) {
				return $.model
			}
			const { taskId } = $.props
			const input = recoveryInput(taskId, failed.status)
			return runRecovery(
				$,
				async () => {
					await readApi().client.projectWorkspaces.skipRepositorySetupStep(input)
					await refresh(taskId)
				},
				SKIP_FAILURE,
			)
		},
		ClickedProjectSettings: ($) => $.run(GoToProjectSettings.make({})),
		SettledAction: ($, { ok, failure }) => {
			const settled = $.evolve({ action: idleAction })
			return ok ? settled : settled.send(UiProvider, UiStateMessage.ShowedToast({ text: failure }))
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('workspace-setup', [props.taskId], ([taskId]) =>
			workspaceSetupStream(taskId).pipe(
				Stream.map((result) => ProjectWorkspaceSetupMessage.ChangedSetup({ setup: workspaceSetupOf(result) })),
			),
		),
		Subscription.make(
			'user',
			userIdStream().pipe(Stream.map((userId) => ProjectWorkspaceSetupMessage.ChangedUserId({ userId }))),
		),
	],
	view: (h, model) => {
		const { waitingForWorkspace } = h.props
		const { failed, working, settled, unknown, checking } = model.setup
		const { action, userId } = model

		if (unknown) {
			return h.div
				.class('notice')
				.attrs({ role: 'alert' })
				.children(
					Icon(h, 'TriangleAlert', TriangleAlert, { class: 'i sm', strokeWidth: 1.6 }),
					h.div.class('body').children(
						h.b.children('Could not check the workspace setup'),
						h.div
							.class('d')
							.children(
								waitingForWorkspace
									? "The host may still be setting it up. The agent starts once it's ready."
									: 'The host may still be setting up your workspace. Check again to see its status.',
							),
						h.div.class('acts').children(
							h.button
								.attrs({ type: 'button' })
								.class('btn')
								.disabled(checking)
								.on('click', ProjectWorkspaceSetupMessage.ClickedCheck())
								.children(checking ? 'Checking…' : 'Check again'),
						),
					),
				)
		}

		if (!failed) {
			if (settled) {
				return h.div.class('worked setup flush').attrs({ role: 'status' }).children('Your workspace is ready')
			}
			return h.div
				.class('worked setup flush')
				.attrs({ role: 'status' })
				.children(
					h.span.class('spin'),
					'Setting up your workspace',
					working ? h.span.class('muted').children(`${stageLine(working)}…`) : null,
				)
		}

		const status = failed.status
		const error = status.error
		const owner = status.userId === userId
		const skippable = error ? SKIPPABLE.includes(error.stage) : false
		const source = error ? SOURCE.includes(error.stage) : false
		const missingCheckout = status.sourcePolicy === 'filesystem_required' && error?.stage === 'checking_source'
		const nextStep = nextStepLine({
			waitingForWorkspace,
			missingCheckout,
			owner,
			source,
			sourcePath: status.sourcePath,
		})
		const detail = [
			error?.stderr?.trim() || error?.message,
			error?.exitCode === undefined ? null : `exit ${error.exitCode}`,
		]
			.filter(Boolean)
			.join('\n')

		return h.div
			.class('notice fail')
			.attrs({ role: 'alert' })
			.children(
				Icon(h, 'TriangleAlert', TriangleAlert, { class: 'i sm', strokeWidth: 1.6 }),
				h.div.class('body').children(
					h.b.children(failureLine(failed)),
					nextStep ? h.div.class('d').children(nextStep) : null,
					detail ? h.pre.class('log').children(detail) : null,
					owner
						? h.div.class('acts').children(
								missingCheckout
									? h.button
											.key('clone')
											.attrs({ type: 'button' })
											.class('btn primary')
											.disabled(action.pending)
											.on('click', ProjectWorkspaceSetupMessage.ClickedCloneInstead())
											.children('Clone it instead')
									: h.button
											.key('retry')
											.attrs({ type: 'button' })
											.class('btn primary')
											.disabled(action.pending)
											.on('click', ProjectWorkspaceSetupMessage.ClickedRetry())
											.children('Retry'),
								skippable
									? h.button
											.key('skip')
											.attrs({ type: 'button' })
											.class('btn')
											.disabled(action.pending)
											.on('click', ProjectWorkspaceSetupMessage.ClickedSkip())
											.children('Skip this step')
									: null,
								source
									? h.a
											.key('settings')
											.attr('href', hrefOf(PROJECT_SETTINGS))
											.class('btn')
											.on(
												'click',
												(click) =>
													isPlainLeftClick(click)
														? ProjectWorkspaceSetupMessage.ClickedProjectSettings()
														: undefined,
												{ preventDefault: true },
											)
											.children('Project settings')
									: null,
							)
						: h.div.class('d').children('Only the person who started this task can retry setup.'),
				),
			)
	},
})

const WorkspaceSetupProps = Schema.Struct({ taskId: Schema.String, waitingForWorkspace: Schema.Boolean })

const WorkspaceSetupMessage = UiSchema.TaggedEnum({
	ChangedTask: { read: opaque<Stream.Success<ReturnType<typeof taskRowStream>>>() },
	ChangedTaskSessions: { read: opaque<Stream.Success<ReturnType<typeof taskSessionsStream>>>() },
	ChangedSetupSource: { source: opaque<TaskWorkspaceSetupSource>() },
})

// A live read that has not delivered yet: the hook's first render, before its rows arrive.
const pending = <A extends { readonly isReady: boolean }>(read: A): A => ({ ...read, isReady: false })

/**
 * Shows workspace progress and recovery, including when setup doesn't block the session.
 *   WorkspaceSetup(h, { props: { taskId, waitingForWorkspace } })
 * A failed action's toast goes through the `UiProvider` above. React drew the project's setup and the task's rows as
 * siblings: when both show, a `display: contents` div holds them, since a component's view is one node.
 */
export const WorkspaceSetup = Html.component({
	name: 'WorkspaceSetup',
	props: WorkspaceSetupProps,
	model: Schema.Struct({
		task: opaque<Stream.Success<ReturnType<typeof taskRowStream>>>(),
		sessions: opaque<Stream.Success<ReturnType<typeof taskSessionsStream>>>(),
		source: opaque<TaskWorkspaceSetupSource>(),
	}),
	message: WorkspaceSetupMessage,
	restore: false,
}).make({
	init: () => ({
		task: pending(noLiveQueryRead()),
		sessions: pending(noLiveQueryRead()),
		source: noTaskWorkspaceSetupSource,
	}),
	update: {
		ChangedTask: ($, { read }) => $.evolve({ task: read }),
		ChangedTaskSessions: ($, { read }) => $.evolve({ sessions: read }),
		ChangedSetupSource: ($, { source }) => $.evolve({ source }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('task', [props.taskId], ([taskId]) =>
			taskRowStream(taskId).pipe(Stream.map((read) => WorkspaceSetupMessage.ChangedTask({ read }))),
		),
		Subscription.make('task-sessions', [props.taskId], ([taskId]) =>
			taskSessionsStream(taskId).pipe(Stream.map((read) => WorkspaceSetupMessage.ChangedTaskSessions({ read }))),
		),
		Subscription.make('workspace-setup-rows', [props.taskId], ([taskId]) =>
			taskWorkspaceSetupSourceStream(taskId).pipe(
				Stream.map((source) => WorkspaceSetupMessage.ChangedSetupSource({ source })),
			),
		),
	],
	view: (h, model) => {
		const { taskId, waitingForWorkspace } = h.props
		const { task, isReady } = taskOf(model.task, model.sessions)
		const setup = taskWorkspaceSetupViewOf(model.source)
		if (!isReady) {
			return h.div.class('boot-mark')
		}
		if (!task) {
			return h.text('')
		}
		// Notifications come from these synced rows, even when a task has no project workspace.
		const taskSetup = () => TaskWorkspaceSetup(h, { task, setup, waitingForWorkspace })
		if (task.workspace_id) {
			const project = ProjectWorkspaceSetup(h, { props: { taskId, waitingForWorkspace } })
			if (setup.isReady && setup.rows.some((row) => row.error)) {
				return h.div.style({ display: 'contents' }).children(project, ...taskSetup())
			}
			return project
		}
		if (!setup.isReady) {
			return h.div.class('boot-mark')
		}
		if (task.workspace_spec || setup.rows.length > 0) {
			const [first, ...rest] = taskSetup()
			return first && rest.length === 0 ? first : h.div.style({ display: 'contents' }).children(first, ...rest)
		}
		return h.div.class('worked setup flush').attrs({ role: 'status' }).children('This task has no workspace setup')
	},
})
