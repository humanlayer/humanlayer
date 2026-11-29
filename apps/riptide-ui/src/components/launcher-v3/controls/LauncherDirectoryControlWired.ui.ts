import { Command, Component, Subscription, type UiStruct, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { recentDirectoriesOf, recentDirectoriesStream } from '@/hooks/live-queries/useRecentDirectories.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { isColocatedHost, localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { pickExistingDirectory } from '@/integrations/desktop/directory-picker'
import { setLastTaskLauncherLocation, type TaskLauncherLocation } from '@/lib/preferences'
import { isDesktop } from '@/lib/utils'
import { projectsV2ListQuery } from '@/queries/projects-v2'

import type { LauncherDirectoryControlState, LauncherDirectoryProjectOption } from './LauncherDirectoryControl'
import { LauncherDirectoryControl } from './LauncherDirectoryControl.ui'

type RecentDirectoriesRead = Stream.Success<ReturnType<typeof recentDirectoriesStream>>

const projectsStream = () => apiQueryStream((api) => projectsV2ListQuery(api.queryClient))

type ProjectsRead = Stream.Success<ReturnType<typeof projectsStream>>

// What the control asks of the form. Order matters: a directory pick is `ChangedDirectorySelection`, then `ChangedDirectory`.
//   ChangedDirectorySelection  the form clears `excludedRepositoryLocalPaths` and `defaultLaunchRepositoryLocalPath`
//                              (to `[]` and `null`), and `projectId` and `projectDefaultRepositoryIdentity` when they are set.
//   ChangedDirectory           the form sets `directory`.
//   ChangedProjectSelection    the form sets `projectId` and clears `projectDefaultRepositoryIdentity`.
//   Blurred                    the form blurs `directory`.
export const LauncherDirectoryControlWiredEvents = UiSchema.TaggedEnum({
	ChangedDirectorySelection: { directory: Schema.String },
	ChangedDirectory: { directory: Schema.String },
	ChangedProjectSelection: { projectId: Schema.String },
	Blurred: {},
	RequestedCreateProject: {},
})

type Events = typeof LauncherDirectoryControlWiredEvents.Type

// The form's `directory`, `hostId` and `projectId` values come in as props. `createProjectEnabled` stands for the React
// `onCreateProject` being given.
export const LauncherDirectoryControlWiredProps = Schema.Struct({
	directory: Schema.String,
	hostId: Schema.NullOr(Schema.String),
	projectId: Schema.NullOr(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
	createProjectEnabled: Schema.optional(Schema.Boolean),
})

const OuterModel = Schema.Struct({
	projectsV2Enabled: Schema.Boolean,
	// Null until the query has answered: the React query was disabled, and read as no projects, until then.
	projectsRead: Schema.NullOr(opaque<ProjectsRead>()),
})

const OuterMessage = UiSchema.TaggedEnum({
	ChangedProjectsV2Enabled: { enabled: Schema.Boolean },
	ChangedProjects: { read: opaque<ProjectsRead>() },
	ReportedDirectoryControl: { event: opaque<Events>() },
})

const InnerProps = Schema.Struct({
	directory: Schema.String,
	hostId: Schema.NullOr(Schema.String),
	projects: opaque<readonly LauncherDirectoryProjectOption[]>(),
	selectedProjectId: Schema.NullOr(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
	createProjectEnabled: Schema.optional(Schema.Boolean),
})

type Props = typeof InnerProps.Type

const InnerModel = Schema.Struct({
	userId: Schema.NullOr(Schema.String),
	recentRead: opaque<RecentDirectoriesRead>(),
	localHostId: Schema.NullOr(Schema.String),
	open: Schema.Boolean,
	// The text typed in the palette: null until the user types.
	draftDirectory: Schema.NullOr(Schema.String),
})

type Model = typeof InnerModel.Type

const InnerMessage = UiSchema.TaggedEnum({
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedRecentDirectories: { read: opaque<RecentDirectoriesRead>() },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	RequestedOpenPalette: {},
	RequestedClosePalette: {},
	UpdatedDraftDirectory: { value: Schema.String },
	ConfirmedDirectory: { value: Schema.String },
	BlurredDirectory: {},
	RequestedPickDirectory: {},
	PickedRecentDirectory: { value: Schema.String },
	PickedProject: { projectId: Schema.String },
	RequestedCreateProject: {},
	CompletedPickDirectory: { selected: Schema.String },
	CompletedWaitBeforeCreateProject: {},
})

type Message = typeof InnerMessage.Type

// `setLastTaskLauncherLocation(hostId, location)`.
const RememberLauncherLocation = Command.make(
	'app/launcherV3/RememberLauncherLocation',
	{ args: { hostId: Schema.String, location: opaque<TaskLauncherLocation>() } },
	({ hostId, location }) =>
		Effect.sync(() => setLastTaskLauncherLocation(hostId, location)).pipe(Effect.as(Component.noop)),
)

class FolderPickerError extends Data.TaggedError('FolderPickerError')<{ readonly cause: unknown }> {}

// The folder picker of the desktop shell. A pick of nothing, or a failure, reports nothing.
const PickDirectory = Command.make('app/launcherV3/PickDirectory', {}, () =>
	Effect.tryPromise({
		try: () => pickExistingDirectory(),
		catch: (cause) => new FolderPickerError({ cause }),
	}).pipe(
		Effect.tapError((error) =>
			Effect.sync(() =>
				toast.error('Could not open the folder picker', {
					description: error.cause instanceof Error ? error.cause.message : String(error.cause),
				}),
			),
		),
		Effect.match({
			onSuccess: (selected) =>
				selected === null ? Component.noop : InnerMessage.CompletedPickDirectory({ selected }),
			onFailure: () => Component.noop,
		}),
	),
)

// The project dialog opens after the command dialog has finished its close transition: overlapping modal transitions can dismiss the new dialog at once.
const WaitBeforeCreateProject = Command.make('app/launcherV3/WaitBeforeCreateProject', {}, () =>
	Effect.sleep('250 millis').pipe(Effect.as(InnerMessage.CompletedWaitBeforeCreateProject())),
)

type Context = Component.Update<Model, Message, Events, Props>

// Re-confirming the same directory still replaces a project selection.
const directoryCommit = (props: Props, next: string): ReadonlyArray<Events> =>
	next === props.directory && props.selectedProjectId === null
		? []
		: [
				LauncherDirectoryControlWiredEvents.ChangedDirectorySelection({ directory: next }),
				LauncherDirectoryControlWiredEvents.ChangedDirectory({ directory: next }),
			]

// `commitDirectory(next)` and the Model change that goes with it; `null` commits nothing.
const commitStep = ($: Context, fields: UiStruct.EvolveFields<Model>, next: string | null) => {
	const events = next === null ? [] : directoryCommit($.props, next)
	const step = $.evolve(fields)
	if (next === null || events.length === 0) {
		return step
	}
	const emitted = step.emit(...events)
	const { hostId } = $.props
	return hostId === null
		? emitted
		: emitted.run(RememberLauncherLocation.make({ hostId, location: { type: 'directory', directory: next } }))
}

const CLOSED = { draftDirectory: null, open: false } satisfies UiStruct.EvolveFields<Model>

const LauncherDirectoryControlWiredForValueDef = Html.component({
	name: 'LauncherDirectoryControlWiredForValue',
	props: InnerProps,
	model: InnerModel,
	message: InnerMessage,
	events: LauncherDirectoryControlWiredEvents,
})

// The control for one host, directory and project: the parent re-keys it when any of them changes, as the React wrapper did.
const LauncherDirectoryControlWiredForValue = LauncherDirectoryControlWiredForValueDef.make({
	init: () => ({
		userId: hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null,
		recentRead: noLiveQueryRead(),
		localHostId: readLocalHostIdState().localHostId,
		open: false,
		draftDirectory: null,
	}),
	update: {
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedRecentDirectories: ($, { read }) => $.evolve({ recentRead: read }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		RequestedOpenPalette: ($) => $.evolve({ open: true }),
		// Closing without edits keeps a project selection; only typed paths replace it.
		RequestedClosePalette: ($) => commitStep($, CLOSED, $.model.draftDirectory),
		UpdatedDraftDirectory: ($, { value }) => $.evolve({ draftDirectory: value }),
		ConfirmedDirectory: ($, { value }) => commitStep($, CLOSED, value),
		BlurredDirectory: ($) => $.emit(LauncherDirectoryControlWiredEvents.Blurred()),
		RequestedPickDirectory: ($) => $.run(PickDirectory.make()),
		PickedRecentDirectory: ($, { value }) => commitStep($, CLOSED, value),
		PickedProject: ($, { projectId }) => {
			const step = $.evolve(CLOSED)
			if ($.props.selectedProjectId === projectId) {
				return step
			}
			const emitted = step.emit(LauncherDirectoryControlWiredEvents.ChangedProjectSelection({ projectId }))
			const { hostId } = $.props
			return hostId === null
				? emitted
				: emitted.run(RememberLauncherLocation.make({ hostId, location: { type: 'project', projectId } }))
		},
		RequestedCreateProject: ($) => $.evolve(CLOSED).run(WaitBeforeCreateProject.make()),
		CompletedPickDirectory: ($, { selected }) => commitStep($, CLOSED, selected),
		CompletedWaitBeforeCreateProject: ($) => $.emit(LauncherDirectoryControlWiredEvents.RequestedCreateProject()),
	},
	subscriptions: ({ model, props }) => [
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => InnerMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make('recent-directories', [props.hostId, model.userId], ([hostId, userId]) =>
			recentDirectoriesStream(hostId, userId).pipe(
				Stream.map((read) => InnerMessage.ChangedRecentDirectories({ read })),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(Stream.map((localHostId) => InnerMessage.ChangedLocalHostId({ localHostId }))),
		),
	],
	view: (h, model) => {
		const { directory, hostId, projects, selectedProjectId, disabled, createProjectEnabled } = h.props
		const recentDirectories = recentDirectoriesOf(model.recentRead.data)
			.filter((path) => path !== directory)
			.slice(0, 5)
		const state: LauncherDirectoryControlState = hostId
			? {
					status: 'ready',
					useFilesystem: isDesktop() && isColocatedHost(model.localHostId, hostId),
					recentDirectories,
					// Recipes are path-free; the selected daemon materializes the workspace.
					projects,
				}
			: { status: 'host-required' }
		return LauncherDirectoryControl(h, {
			props: {
				state,
				value: directory,
				searchValue: model.draftDirectory ?? '',
				selectedProject: projects.find((project) => project.id === selectedProjectId) ?? null,
				open: model.open,
				disabled,
				createProjectEnabled,
			},
			onEmit: {
				RequestedOpen: () => InnerMessage.RequestedOpenPalette(),
				RequestedClose: () => InnerMessage.RequestedClosePalette(),
				UpdatedSearch: ({ value }) => InnerMessage.UpdatedDraftDirectory({ value }),
				Confirmed: ({ value }) => InnerMessage.ConfirmedDirectory({ value }),
				Blurred: () => InnerMessage.BlurredDirectory(),
				RequestedPickDirectory: () => InnerMessage.RequestedPickDirectory(),
				PickedRecent: ({ value }) => InnerMessage.PickedRecentDirectory({ value }),
				PickedProject: ({ projectId }) => InnerMessage.PickedProject({ projectId }),
				RequestedCreateProject: () => InnerMessage.RequestedCreateProject(),
			},
		})
	},
})

/**
 * `LauncherDirectoryControlWired(h, { props: { directory, hostId, projectId, disabled?, createProjectEnabled? }, onEmit:
 * { ChangedDirectorySelection: ({ directory }) => msg, ChangedDirectory: ({ directory }) => msg,
 * ChangedProjectSelection: ({ projectId }) => msg, Blurred, RequestedCreateProject } })`: the working-directory button
 * and its palette, with the projects, the recent directories of the host and the folder picker of the desktop shell.
 * See `LauncherDirectoryControlWiredEvents` for what the form does with each event.
 */
export const LauncherDirectoryControlWired = Html.component({
	name: 'LauncherDirectoryControlWired',
	props: LauncherDirectoryControlWiredProps,
	model: OuterModel,
	message: OuterMessage,
	events: LauncherDirectoryControlWiredEvents,
}).make({
	init: () => ({
		projectsV2Enabled: useSettingsStore.getState().projectsV2Enabled,
		projectsRead: null,
	}),
	update: {
		ChangedProjectsV2Enabled: ($, { enabled }) => $.evolve({ projectsV2Enabled: enabled }),
		ChangedProjects: ($, { read }) => $.evolve({ projectsRead: read }),
		ReportedDirectoryControl: ($, { event }) => $.emit(event),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'projects-v2-enabled',
			zustandStream(useSettingsStore, (state) => state.projectsV2Enabled).pipe(
				Stream.map((enabled) => OuterMessage.ChangedProjectsV2Enabled({ enabled })),
			),
		),
		model.projectsV2Enabled &&
			Subscription.make(
				'projects',
				projectsStream().pipe(Stream.map((read) => OuterMessage.ChangedProjects({ read }))),
			),
	],
	view: (h, model) => {
		const { directory, hostId, projectId } = h.props
		const { projectsV2Enabled, projectsRead } = model
		const projects: readonly LauncherDirectoryProjectOption[] = (
			projectsV2Enabled && projectsRead !== null && !projectsRead.isError
				? (projectsRead.data?.projects ?? [])
				: []
		).map((item) => ({
			id: item.id,
			name: item.name,
			repositoryCount: item.repositories.length,
		}))
		return LauncherDirectoryControlWiredForValue(h, {
			key: `${hostId ?? 'no-host'}:${directory}:${projectId ?? ''}`,
			props: {
				directory,
				hostId,
				projects,
				selectedProjectId: projectId,
				disabled: h.props.disabled,
				createProjectEnabled: projectsV2Enabled ? h.props.createProjectEnabled : undefined,
			},
			onEmit: {
				ChangedDirectorySelection: (event) => OuterMessage.ReportedDirectoryControl({ event }),
				ChangedDirectory: (event) => OuterMessage.ReportedDirectoryControl({ event }),
				ChangedProjectSelection: (event) => OuterMessage.ReportedDirectoryControl({ event }),
				Blurred: (event) => OuterMessage.ReportedDirectoryControl({ event }),
				RequestedCreateProject: (event) => OuterMessage.ReportedDirectoryControl({ event }),
			},
		})
	},
})
