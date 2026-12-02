import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { deriveRepositoryPlacement } from '@humanlayer/db/utils/repository-directory'
import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Pencil } from 'lucide'

import { RepositoryDirectoryDialog } from '@/components/RepositoryDirectoryDialog.ui'
import type { TaskWorkspaceSetupView } from '@/hooks/live-queries/useTaskWorkspaceSetup.ui'
import { isColocatedHost, localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'

import {
	diagnoseWorkspaceSetup,
	retryWorkspaceSetup,
	skipWorkspaceSetupStep,
	updateWorkspaceRepositoryDirectory,
} from './useWorkspaceSetupActions.ui'
import { WorkspaceSetupCard, WorkspaceSetupRepoDetails } from './WorkspaceSetupCard.ui'

type SetupRow = NonNullable<TaskWorkspaceSetupView['activeRow']>
type StatusMessage = typeof WiredWorkspaceSetupStatusMessage.Type

// SAFETY: the card helpers draw only elements and text, but their builders are typed with an `unknown` requirement under
// this component's message union; nothing they draw needs a service.
const withoutRequirements = (content: View.Content<StatusMessage, unknown>) =>
	content as View.Content<StatusMessage, never>

export const WiredWorkspaceSetupStatusProps = Schema.Struct({
	taskId: Schema.String,
	taskName: Schema.String,
	setup: opaque<TaskWorkspaceSetupView>(),
	workspaceSpec: Schema.optional(Schema.NullOr(opaque<WorkspaceSpec>())),
	hasSession: Schema.optional(Schema.Boolean),
	localPath: Schema.optional(Schema.String),
	renderEditTrigger: Schema.optional(Schema.Boolean),
})

const BusyAction = Schema.NullOr(Schema.Literals(['retry', 'skip', 'updateRepositoryDirectory']))

const WiredWorkspaceSetupStatusMessage = UiSchema.TaggedEnum({
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ClickedEdit: {},
	ClickedChangeRepositoryDirectory: {},
	ClickedRetry: {},
	ClickedSkip: {},
	ClickedDiagnose: {},
	ContinuedRepositoryDialog: { repositoryDirectory: Schema.String },
	CancelledRepositoryDialog: {},
	CompletedRetryWorkspaceSetup: {},
	CompletedSkipWorkspaceSetupStep: {},
	CompletedUpdateRepositoryDirectory: { updated: Schema.Boolean },
})

const RetryWorkspaceSetup = Command.make(
	'app/task-detail/RetryWorkspaceSetup',
	{ args: { taskId: Schema.String, row: opaque<SetupRow>() } },
	({ taskId, row }) =>
		retryWorkspaceSetup({ taskId, row }).pipe(
			Effect.as(WiredWorkspaceSetupStatusMessage.CompletedRetryWorkspaceSetup()),
		),
)

const SkipWorkspaceSetupStep = Command.make(
	'app/task-detail/SkipWorkspaceSetupStep',
	{ args: { taskId: Schema.String, row: opaque<SetupRow>() } },
	({ taskId, row }) =>
		skipWorkspaceSetupStep({ taskId, row }).pipe(
			Effect.as(WiredWorkspaceSetupStatusMessage.CompletedSkipWorkspaceSetupStep()),
		),
)

const DiagnoseWorkspaceSetup = Command.make(
	'app/task-detail/DiagnoseWorkspaceSetup',
	{ args: { taskId: Schema.String, taskName: Schema.String, row: opaque<SetupRow>() } },
	({ taskId, taskName, row }) => diagnoseWorkspaceSetup({ taskId, taskName, row }).pipe(Effect.as(Component.noop)),
)

const UpdateRepositoryDirectory = Command.make(
	'app/task-detail/UpdateRepositoryDirectory',
	{ args: { taskId: Schema.String, row: opaque<SetupRow>(), repositoryDirectory: Schema.String } },
	({ taskId, row, repositoryDirectory }) =>
		updateWorkspaceRepositoryDirectory({ taskId, row, repositoryDirectory }).pipe(
			Effect.map((updated) => WiredWorkspaceSetupStatusMessage.CompletedUpdateRepositoryDirectory({ updated })),
		),
)

// The dialog is drawn inside the button (a component draws one node), so a click in the dialog bubbles up to it: only a
// click that did not come from the dialog's popup opens the dialog.
const ClickEditButton = Mount.makeStream('ClickEditButton', {}, (node: HTMLElement) =>
	Stream.callback<null>(
		Effect.fnUntraced(function* (queue) {
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					const onClick = (event: MouseEvent) => {
						const popup = event.target instanceof Element ? event.target.closest('[popover]') : null
						if (popup !== null && node.contains(popup)) {
							return
						}
						Queue.offerUnsafe(queue, null)
					}
					node.addEventListener('click', onClick)
					return onClick
				}),
				(onClick) => Effect.sync(() => node.removeEventListener('click', onClick)),
			)
		}),
	),
)

const initialRepositoryDirectoryOf = (resolvedSpec: SetupRow['resolved_workspace_spec']) => {
	if (!resolvedSpec) {
		return ''
	}
	return resolvedSpec.repos.length === 1
		? resolvedSpec.directory
		: deriveRepositoryPlacement(resolvedSpec).repositoryDirectory
}

/**
 * Draw it as `WiredWorkspaceSetupStatus(h, { props: { taskId, taskName, setup, workspaceSpec?, hasSession?, localPath?, renderEditTrigger? } })`.
 * With `renderEditTrigger` it is the Edit button (the repository dialog is drawn inside it, as a component has one root);
 * with `localPath` the details under that repo; otherwise the setup card. It draws nothing while there is no active row.
 */
export const WiredWorkspaceSetupStatus = Html.component({
	name: 'WiredWorkspaceSetupStatus',
	props: WiredWorkspaceSetupStatusProps,
	model: Schema.Struct({
		repositoryDialogOpen: Schema.Boolean,
		busyAction: BusyAction,
		localHostId: Schema.NullOr(Schema.String),
	}),
	message: WiredWorkspaceSetupStatusMessage,
}).make({
	init: () => ({
		repositoryDialogOpen: false,
		busyAction: null,
		localHostId: readLocalHostIdState().localHostId,
	}),
	update: {
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ClickedEdit: ($) => $.evolve({ repositoryDialogOpen: true }),
		ClickedChangeRepositoryDirectory: ($) => $.evolve({ repositoryDialogOpen: true }),
		ClickedRetry: ($) => {
			const row = $.props.setup.activeRow
			if (!row?.error) {
				return $.model
			}
			return $.evolve({ busyAction: 'retry' }).run(RetryWorkspaceSetup.make({ taskId: $.props.taskId, row }))
		},
		ClickedSkip: ($) => {
			const row = $.props.setup.activeRow
			if (!row?.error || (row.error.stage !== 'copy_globs' && row.error.stage !== 'setup_command')) {
				return $.model
			}
			return $.evolve({ busyAction: 'skip' }).run(SkipWorkspaceSetupStep.make({ taskId: $.props.taskId, row }))
		},
		ClickedDiagnose: ($) => {
			const row = $.props.setup.activeRow
			if (!row) {
				return $.model
			}
			return $.run(DiagnoseWorkspaceSetup.make({ taskId: $.props.taskId, taskName: $.props.taskName, row }))
		},
		ContinuedRepositoryDialog: ($, { repositoryDirectory }) => {
			const row = $.props.setup.activeRow
			if (!row) {
				return $.model
			}
			return $.evolve({ busyAction: 'updateRepositoryDirectory' }).run(
				UpdateRepositoryDirectory.make({ taskId: $.props.taskId, row, repositoryDirectory }),
			)
		},
		CancelledRepositoryDialog: ($) => $.evolve({ repositoryDialogOpen: false }),
		CompletedRetryWorkspaceSetup: ($) => $.evolve({ busyAction: null }),
		CompletedSkipWorkspaceSetupStep: ($) => $.evolve({ busyAction: null }),
		CompletedUpdateRepositoryDirectory: ($, { updated }) =>
			updated ? $.evolve({ busyAction: null, repositoryDialogOpen: false }) : $.evolve({ busyAction: null }),
	},
	subscriptions: () => [
		Subscription.make(
			'local-host',
			localHostIdStream().pipe(
				Stream.map((localHostId) => WiredWorkspaceSetupStatusMessage.ChangedLocalHostId({ localHostId })),
			),
		),
	],
	view: (h, model) => {
		const { setup, workspaceSpec, hasSession, localPath, renderEditTrigger = false } = h.props
		const row = setup.activeRow
		if (!row) {
			return h.text('')
		}
		const resolvedSpec = row.resolved_workspace_spec
		const repositoryDialog =
			model.repositoryDialogOpen && workspaceSpec
				? RepositoryDirectoryDialog(h, {
						key: `${row.id}:${row.updated_at}`,
						props: {
							open: true,
							workspaceSpec,
							hostId: row.host_id,
							hostName: setup.activeHostName,
							isColocated: isColocatedHost(model.localHostId, row.host_id),
							initialDirectory: initialRepositoryDirectoryOf(resolvedSpec),
						},
						onEmit: {
							Continued: ({ repositoryDirectory }) =>
								WiredWorkspaceSetupStatusMessage.ContinuedRepositoryDialog({ repositoryDirectory }),
							Cancelled: () => WiredWorkspaceSetupStatusMessage.CancelledRepositoryDialog(),
						},
					})
				: null

		if (renderEditTrigger) {
			if (!workspaceSpec || !resolvedSpec) {
				return h.text('')
			}
			return Button(h, { variant: 'ghost', size: 'sm', class: 'h-7 shrink-0 px-2 text-[10px]' })
				.onMount(ClickEditButton().pipe(Mount.map(() => WiredWorkspaceSetupStatusMessage.ClickedEdit())))
				.disabled(model.busyAction === 'updateRepositoryDirectory')
				.children(Icon(h, 'Pencil', Pencil, { class: 'mr-1 size-3' }), ' Edit', repositoryDialog)
		}

		if (row.status === 'done' && !row.error) {
			return h.text('')
		}

		const failureMessages: {
			readonly busyAction: typeof model.busyAction
			readonly onRetry: StatusMessage | undefined
			readonly onSkip: StatusMessage | undefined
			readonly onDiagnose: StatusMessage | undefined
			readonly onChangeRepositoryDirectory: StatusMessage | undefined
		} = {
			busyAction: model.busyAction,
			onRetry: row.error ? WiredWorkspaceSetupStatusMessage.ClickedRetry() : undefined,
			onSkip: row.error ? WiredWorkspaceSetupStatusMessage.ClickedSkip() : undefined,
			onDiagnose: row.error ? WiredWorkspaceSetupStatusMessage.ClickedDiagnose() : undefined,
			onChangeRepositoryDirectory: workspaceSpec
				? WiredWorkspaceSetupStatusMessage.ClickedChangeRepositoryDirectory()
				: undefined,
		}

		if (localPath) {
			const details = WorkspaceSetupRepoDetails<StatusMessage>(h, {
				row,
				localPath,
				workspaceSpec,
				...failureMessages,
			})
			if (details === null) {
				return repositoryDialog ?? h.text('')
			}
			return withoutRequirements(details.children(repositoryDialog))
		}

		return withoutRequirements(
			WorkspaceSetupCard<StatusMessage>(h, {
				row,
				hostName: setup.activeHostName,
				workspaceSpec,
				hasSession,
				setupBlocksFirstSession: setup.isBlockingFirstSession,
				...failureMessages,
			}).children(repositoryDialog),
		)
	},
})
