import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { archivedSessionsStream } from '@/hooks/live-queries/useArchivedSessions.ui'
import { type EditorType, type SendMessageKeybinding, useSettingsStore } from '@/hooks/stores/settingsStore'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { toggleMinimalistLayout } from '@/hooks/use-minimalist-layout.ui'
import { EDITOR_OPTIONS } from '@/lib/preferences'
import {
	batchQueueDeliveryStream,
	batchQueueSaveFailedMessage,
	setBatchQueueDelivery,
} from '@/minimalist/lib/batch-queue.ui'
import { buildTaskTree, settingUpTaskIds } from '@/minimalist/lib/data'
import {
	allSessionsStream,
	archivedProjectsStream,
	projectsStream,
	taskTreeTasksStream,
	type WorkspaceProjects,
	workspaceProjectsStream,
	workspaceTaskIdsKey,
} from '@/minimalist/lib/data.ui'
import { formatAgo, toMs } from '@/minimalist/lib/format'
import { branchName, type GitPrefs, readGitPrefs, setGitPrefs } from '@/minimalist/lib/git-prefs'
import { gitPrefsStream } from '@/minimalist/lib/git-prefs.ui'
import {
	osNotificationsEnabled,
	osNotificationsSupported,
	setOsNotificationsEnabled,
} from '@/minimalist/lib/os-notifications'
import { sessionName } from '@/minimalist/lib/session-name'
import { SHORTCUTS } from '@/minimalist/lib/shortcuts'
import type { ThemePreference } from '@/minimalist/lib/ui-state'
import {
	ActionState,
	canRunAction,
	idleAction,
	RunAction,
	settledAction,
	startedAction,
} from '@/minimalist/lib/use-action.ui'
import { failedSetupsKey, failedSetupsStream } from '@/minimalist/lib/workspace-setup.ui'

import { Segmented, SettingRow, SettingsGroup, Toggle } from './SettingsControls.ui'

const THEMES: Array<{ value: ThemePreference; label: string }> = [
	{ value: 'system', label: 'System' },
	{ value: 'light', label: 'Light' },
	{ value: 'dark', label: 'Dark' },
]

const SEND_KEYS: Array<{ value: SendMessageKeybinding; label: string }> = [
	{ value: 'enter', label: 'Enter' },
	{ value: 'mod+enter', label: '⌘ Enter' },
]

// The pages return several siblings; a component's view is one node, so each page draws them in this wrapper. It is
// `display: contents`, so the sections stay laid out as children of the page.
const PAGE_STYLE = { display: 'contents' } as const

const ThemeSchema = Schema.Literals(['system', 'light', 'dark'])

const SendKeySchema = Schema.Literals(['enter', 'mod+enter'])

// -- General ---------------------------------------------------------------------------------------------------------

export const GeneralSettingsPageProps = Schema.Struct({ theme: ThemeSchema })

export const GeneralSettingsPageEvents = UiSchema.TaggedEnum({
	RequestedTheme: { theme: ThemeSchema },
	RequestedToast: { text: Schema.String },
})

const GeneralMessage = UiSchema.TaggedEnum({
	ChangedSendKey: { value: SendKeySchema },
	ChangedBatch: { batch: Schema.Boolean },
	ChangedSounds: { sounds: Schema.Boolean },
	ChangedEditor: { editor: opaque<EditorType>() },
	PickedTheme: { theme: ThemeSchema },
	ToggledMinimalist: {},
	PickedSendKey: { value: SendKeySchema },
	ToggledBatch: { checked: Schema.Boolean },
	ToggledSounds: { checked: Schema.Boolean },
	PickedEditor: { value: Schema.String },
	ToggledDesktopNotifications: { checked: Schema.Boolean },
	SettledDesktopNotifications: { on: Schema.Boolean },
	FailedSaveBatch: {},
})

const ToggleMinimalist = Command.make('app/minimalist/ToggleMinimalist', {}, () =>
	toggleMinimalistLayout.pipe(Effect.as(Component.noop)),
)

const StoreSendKey = Command.make('app/minimalist/StoreSendKey', { args: { value: SendKeySchema } }, ({ value }) =>
	Effect.sync(() => {
		useSettingsStore.getState().setSendMessageKeybinding(value)
		return Component.noop
	}),
)

const StoreSounds = Command.make('app/minimalist/StoreSounds', { args: { enabled: Schema.Boolean } }, ({ enabled }) =>
	Effect.sync(() => {
		useSettingsStore.getState().setNotificationSoundsEnabled(enabled)
		return Component.noop
	}),
)

const StoreEditor = Command.make(
	'app/minimalist/StoreEditor',
	{ args: { editor: opaque<EditorType>() } },
	({ editor }) =>
		Effect.sync(() => {
			useSettingsStore.getState().setDefaultEditor(editor)
			return Component.noop
		}),
)

// Batch mode moves first and moves back if the save fails.
const SaveBatch = Command.make('app/minimalist/SaveBatch', { args: { next: Schema.Boolean } }, ({ next }) =>
	setBatchQueueDelivery(next).pipe(
		Effect.match({
			onSuccess: () => Component.noop,
			onFailure: () => GeneralMessage.FailedSaveBatch(),
		}),
	),
)

const ChangeDesktopNotifications = Command.make(
	'app/minimalist/ChangeDesktopNotifications',
	{ args: { next: Schema.Boolean } },
	({ next }) =>
		Effect.promise(async () => {
			if (next && Notification.permission !== 'granted') {
				await Notification.requestPermission()
			}
			setOsNotificationsEnabled(next)
			return GeneralMessage.SettledDesktopNotifications({ on: osNotificationsEnabled() })
		}),
)

/**
 * Appearance, messages, notifications and the editor. The theme is the caller's: it comes in as a prop and a pick comes
 * back as `RequestedTheme`. A toast to show comes back as `RequestedToast`.
 *   GeneralSettingsPage(h, { props: { theme }, onEmit: { RequestedTheme: ..., RequestedToast: ... } })
 */
export const GeneralSettingsPage = Html.component({
	name: 'MinimalistGeneralSettingsPage',
	props: GeneralSettingsPageProps,
	model: Schema.Struct({
		sendKey: SendKeySchema,
		batch: Schema.Boolean,
		sounds: Schema.Boolean,
		editor: opaque<EditorType>(),
		desktopOn: Schema.Boolean,
	}),
	message: GeneralMessage,
	events: GeneralSettingsPageEvents,
	restore: false,
}).make({
	init: () => {
		const settings = useSettingsStore.getState()
		return {
			sendKey: settings.sendMessageKeybinding,
			batch: settings.preferBatchQueueDelivery,
			sounds: settings.notificationSoundsEnabled,
			editor: settings.defaultEditor,
			desktopOn: osNotificationsEnabled(),
		}
	},
	update: {
		ChangedSendKey: ($, { value }) => $.evolve({ sendKey: value }),
		ChangedBatch: ($, { batch }) => $.evolve({ batch }),
		ChangedSounds: ($, { sounds }) => $.evolve({ sounds }),
		ChangedEditor: ($, { editor }) => $.evolve({ editor }),
		PickedTheme: ($, { theme }) => $.emit(GeneralSettingsPageEvents.RequestedTheme({ theme })),
		ToggledMinimalist: ($) => $.run(ToggleMinimalist.make({})),
		PickedSendKey: ($, { value }) => $.evolve({ sendKey: value }).run(StoreSendKey.make({ value })),
		ToggledBatch: ($, { checked }) => $.evolve({ batch: checked }).run(SaveBatch.make({ next: checked })),
		ToggledSounds: ($, { checked }) => $.evolve({ sounds: checked }).run(StoreSounds.make({ enabled: checked })),
		PickedEditor: ($, { value }) => {
			const option = EDITOR_OPTIONS.find((entry) => entry.value === value)
			return option ? $.evolve({ editor: option.value }).run(StoreEditor.make({ editor: option.value })) : $.model
		},
		ToggledDesktopNotifications: ($, { checked }) => $.run(ChangeDesktopNotifications.make({ next: checked })),
		SettledDesktopNotifications: ($, { on }) => $.evolve({ desktopOn: on }),
		FailedSaveBatch: ($) => $.emit(GeneralSettingsPageEvents.RequestedToast({ text: batchQueueSaveFailedMessage })),
	},
	subscriptions: () => [
		Subscription.make(
			'send-key',
			zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding).pipe(
				Stream.map((value) => GeneralMessage.ChangedSendKey({ value })),
			),
		),
		Subscription.make(
			'batch',
			batchQueueDeliveryStream().pipe(Stream.map((batch) => GeneralMessage.ChangedBatch({ batch }))),
		),
		Subscription.make(
			'sounds',
			zustandStream(useSettingsStore, (state) => state.notificationSoundsEnabled).pipe(
				Stream.map((sounds) => GeneralMessage.ChangedSounds({ sounds })),
			),
		),
		Subscription.make(
			'editor',
			zustandStream(useSettingsStore, (state) => state.defaultEditor).pipe(
				Stream.map((editor) => GeneralMessage.ChangedEditor({ editor })),
			),
		),
	],
	view: (h, model) => {
		const { sendKey, batch, sounds, editor, desktopOn } = model
		const denied = osNotificationsSupported() && Notification.permission === 'denied'
		return h.div.style(PAGE_STYLE).children(
			SettingsGroup(h, {
				title: 'Appearance',
				children: [
					SettingRow(h, {
						label: 'Theme',
						description: "System follows your computer's light or dark setting",
						children: [
							Segmented(h, {
								label: 'Theme',
								value: h.props.theme,
								options: THEMES,
								onChange: (theme) => GeneralMessage.PickedTheme({ theme }),
							}),
						],
					}).key('theme'),
					SettingRow(h, {
						label: 'Minimalist interface',
						description: 'Turn off to return to the standard interface on this device',
						htmlFor: 'minimalist-ui-enabled',
						children: [
							Toggle(h, {
								id: 'minimalist-ui-enabled',
								label: 'Minimalist interface',
								checked: true,
								onChange: () => GeneralMessage.ToggledMinimalist(),
							}),
						],
					}).key('minimalist'),
				],
			}).key('appearance'),
			SettingsGroup(h, {
				title: 'Messages',
				children: [
					SettingRow(h, {
						label: 'Send with',
						description: 'The other key combination adds a new line',
						children: [
							Segmented(h, {
								label: 'Send with',
								value: sendKey,
								options: SEND_KEYS,
								onChange: (value) => GeneralMessage.PickedSendKey({ value }),
							}),
						],
					}).key('send-with'),
					SettingRow(h, {
						label: 'Batch mode',
						description:
							'When the agent finishes, send every queued message at once instead of one at a time',
						htmlFor: 'batch-queue',
						children: [
							Toggle(h, {
								id: 'batch-queue',
								label: 'Batch mode',
								checked: batch,
								onChange: (checked) => GeneralMessage.ToggledBatch({ checked }),
							}),
						],
					}).key('batch'),
				],
			}).key('messages'),
			SettingsGroup(h, {
				title: 'Notifications',
				children: [
					SettingRow(h, {
						label: 'Sound',
						description:
							'Play a sound when a session finishes or needs you, or someone comments on your work, while HumanLayer is in the background',
						htmlFor: 'notification-sounds',
						children: [
							Toggle(h, {
								id: 'notification-sounds',
								label: 'Sound',
								checked: sounds,
								onChange: (checked) => GeneralMessage.ToggledSounds({ checked }),
							}),
						],
					}).key('sound'),
					osNotificationsSupported()
						? SettingRow(h, {
								label: 'Desktop notifications',
								description: denied
									? 'Blocked. Allow notifications for HumanLayer in your system or browser settings.'
									: 'When a session needs approval, finishes or fails, or someone comments on your work. Click one to open it.',
								htmlFor: 'os-notifications',
								children: [
									Toggle(h, {
										id: 'os-notifications',
										label: 'Desktop notifications',
										checked: desktopOn,
										onChange: (checked) => GeneralMessage.ToggledDesktopNotifications({ checked }),
									}),
								],
							}).key('desktop')
						: null,
				],
			}).key('notifications'),
			SettingsGroup(h, {
				title: 'Editor',
				children: [
					SettingRow(h, {
						label: 'Open files in',
						description: "Used when you open a session's directory",
						htmlFor: 'default-editor',
						children: [
							h.select
								.attrs({ id: 'default-editor' })
								.class('select')
								.value(editor)
								.on('change', ({ value }) => GeneralMessage.PickedEditor({ value }))
								.children(
									EDITOR_OPTIONS.map((option) =>
										h.option
											.key(option.value)
											.attrs({ value: option.value })
											.children(option.value === 'system' ? 'System default' : option.label),
									),
								),
						],
					}).key('editor'),
				],
			}).key('editor-group'),
		)
	},
})

// -- Git -------------------------------------------------------------------------------------------------------------

const MERGE_METHODS: Array<{ value: GitPrefs['mergeMethod']; label: string }> = [
	{ value: 'github', label: "Repository's default" },
	{ value: 'SQUASH', label: 'Squash and merge' },
	{ value: 'MERGE', label: 'Merge commit' },
	{ value: 'REBASE', label: 'Rebase and merge' },
]

const GitMessage = UiSchema.TaggedEnum({
	ChangedGitPrefs: { prefs: opaque<GitPrefs>() },
	UpdatedBranchPrefix: { value: Schema.String },
	ToggledDraftPullRequests: { checked: Schema.Boolean },
	PickedMergeMethod: { value: Schema.String },
	UpdatedCommitInstructions: { value: Schema.String },
	UpdatedPullRequestInstructions: { value: Schema.String },
})

const StoreGitPrefs = Command.make(
	'app/minimalist/StoreGitPrefs',
	{ args: { patch: opaque<Partial<GitPrefs>>() } },
	({ patch }) =>
		Effect.sync(() => {
			setGitPrefs(patch)
			return Component.noop
		}),
)

const InstructionsRow = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly id: string
		readonly label: string
		readonly description: string
		readonly placeholder: string
		readonly value: string
		readonly onChange: (value: string) => Msg
	},
) =>
	h.div.class('srow stack').children(
		h.div
			.class('l')
			.children(
				h.label.attr('for', input.id).children(h.b.children(input.label)),
				h.span.children(input.description),
			),
		h.textarea
			.attrs({ id: input.id, rows: '3', placeholder: input.placeholder })
			.class('sinput')
			.value(input.value)
			.on('input', ({ value }) => input.onChange(value)),
	)

/**
 * Each setting shapes what the Commit, Open PR and Merge buttons ask for. Git itself still runs on the host.
 *   GitSettingsPage(h, { props: {} })
 */
export const GitSettingsPage = Html.component({
	name: 'MinimalistGitSettingsPage',
	props: Schema.Struct({}),
	model: Schema.Struct({ prefs: opaque<GitPrefs>() }),
	message: GitMessage,
	events: UiSchema.TaggedEnum({}),
	restore: false,
}).make({
	init: () => ({ prefs: readGitPrefs() }),
	update: {
		ChangedGitPrefs: ($, { prefs }) => $.evolve({ prefs }),
		UpdatedBranchPrefix: ($, { value }) => savePrefs($, { branchPrefix: value }),
		ToggledDraftPullRequests: ($, { checked }) => savePrefs($, { draftPullRequests: checked }),
		PickedMergeMethod: ($, { value }) => {
			const method = MERGE_METHODS.find((entry) => entry.value === value)
			return method ? savePrefs($, { mergeMethod: method.value }) : $.model
		},
		UpdatedCommitInstructions: ($, { value }) => savePrefs($, { commitInstructions: value }),
		UpdatedPullRequestInstructions: ($, { value }) => savePrefs($, { pullRequestInstructions: value }),
	},
	subscriptions: () => [
		Subscription.make(
			'git-prefs',
			gitPrefsStream().pipe(Stream.map((prefs) => GitMessage.ChangedGitPrefs({ prefs }))),
		),
	],
	view: (h, { prefs }) =>
		h.div.style(PAGE_STYLE).children(
			h.p
				.class('settings-lede')
				.key('lede')
				.children(
					'The Commit and Open PR buttons send the agent a message. These settings shape that message. They apply on this device.',
				),
			SettingsGroup(h, {
				title: 'Branches',
				children: [
					SettingRow(h, {
						label: 'Branch prefix',
						description: `Project tasks get branches like ${branchName(prefs.branchPrefix, 'fix-login-a1b2')}`,
						htmlFor: 'git-branch-prefix',
						children: [
							h.input
								.attrs({ id: 'git-branch-prefix', placeholder: 'None', spellcheck: 'false' })
								.class('sinput')
								.value(prefs.branchPrefix)
								.on('input', ({ value }) => GitMessage.UpdatedBranchPrefix({ value })),
						],
					}).key('branch-prefix'),
				],
			}).key('branches'),
			SettingsGroup(h, {
				title: 'Pull requests',
				children: [
					SettingRow(h, {
						label: 'Open as drafts',
						description: 'Open PR asks for a draft. You can still change it for each PR.',
						htmlFor: 'git-draft',
						children: [
							Toggle(h, {
								id: 'git-draft',
								label: 'Open as drafts',
								checked: prefs.draftPullRequests,
								onChange: (checked) => GitMessage.ToggledDraftPullRequests({ checked }),
							}),
						],
					}).key('draft'),
					SettingRow(h, {
						label: 'Merge method',
						description: 'What the Merge button in the PR panel does',
						htmlFor: 'git-merge-method',
						children: [
							h.select
								.attrs({ id: 'git-merge-method' })
								.class('select')
								.value(prefs.mergeMethod)
								.on('change', ({ value }) => GitMessage.PickedMergeMethod({ value }))
								.children(
									MERGE_METHODS.map((option) =>
										h.option
											.key(option.value)
											.attrs({ value: option.value })
											.children(option.label),
									),
								),
						],
					}).key('merge-method'),
				],
			}).key('pull-requests'),
			SettingsGroup(h, {
				title: 'Instructions',
				children: [
					InstructionsRow(h, {
						id: 'git-commit-instructions',
						label: 'Commit instructions',
						description: 'Added to every commit request',
						placeholder: 'For example: use Conventional Commits and keep the subject under 60 characters.',
						value: prefs.commitInstructions,
						onChange: (value) => GitMessage.UpdatedCommitInstructions({ value }),
					}).key('commit-instructions'),
					InstructionsRow(h, {
						id: 'git-pr-instructions',
						label: 'PR instructions',
						description: 'Added to every Open PR request',
						placeholder: 'For example: link the Linear ticket and list how you tested the change.',
						value: prefs.pullRequestInstructions,
						onChange: (value) => GitMessage.UpdatedPullRequestInstructions({ value }),
					}).key('pr-instructions'),
				],
			}).key('instructions'),
		),
})

type GitUpdate = Component.Update<{ readonly prefs: GitPrefs }, typeof GitMessage.Type, never, Record<string, never>>

// The input shows what was typed at once; the store confirms it on the next tick.
function savePrefs($: GitUpdate, patch: Partial<GitPrefs>) {
	return $.evolve({ prefs: { ...$.model.prefs, ...patch } }).run(StoreGitPrefs.make({ patch }))
}

// -- Keyboard shortcuts ----------------------------------------------------------------------------------------------

const ShortcutsMessage = UiSchema.TaggedEnum({ ChangedSendKey: { value: SendKeySchema } })

const Keys = <Msg>(h: Html.H<Msg>, keys: string) =>
	h.span
		.class('keys')
		.children(keys.split(' ').map((key, index) => h.span.key(`${key}-${index}`).class('kbd').children(key)))

/** The shortcuts the app runs, and the keys of the composer and the approval cards. */
export const ShortcutsSettingsPage = Html.component({
	name: 'MinimalistShortcutsSettingsPage',
	props: Schema.Struct({}),
	model: Schema.Struct({ sendKey: SendKeySchema }),
	message: ShortcutsMessage,
	events: UiSchema.TaggedEnum({}),
	restore: false,
}).make({
	init: () => ({ sendKey: useSettingsStore.getState().sendMessageKeybinding }),
	update: { ChangedSendKey: ($, { value }) => $.evolve({ sendKey: value }) },
	subscriptions: () => [
		Subscription.make(
			'send-key',
			zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding).pipe(
				Stream.map((value) => ShortcutsMessage.ChangedSendKey({ value })),
			),
		),
	],
	view: (h, { sendKey }) => {
		const titles = [...new Set(SHORTCUTS.map((shortcut) => shortcut.group))]
		const groups: Array<{ title: string; rows: Array<[string, string]> }> = [
			...titles.map((title) => ({
				title,
				rows: SHORTCUTS.filter((shortcut) => shortcut.group === title).map((shortcut): [string, string] => [
					shortcut.label,
					shortcut.keys,
				]),
			})),
			// These work only where they apply, so they live with the composer and the cards rather than the table.
			{
				title: 'Composer',
				rows: [
					['Send', sendKey === 'enter' ? 'Enter' : '⌘ Enter'],
					['New line', sendKey === 'enter' ? '⇧ Enter' : 'Enter'],
					['Stop the agent', 'Esc Esc'],
					['Commands and skills', '/'],
					['Mention a document or file', '@'],
				],
			},
			{
				title: 'Approvals',
				rows: [
					['Approve', 'Enter'],
					['Deny', 'D'],
					['Pick an answer', '1 2 3 4'],
				],
			},
		]
		return h.div.style(PAGE_STYLE).children(
			h.p
				.key('lede')
				.class('settings-lede')
				.children(
					'Single keys work only inside a focused approval or question, so typing elsewhere never triggers an action.',
				),
			groups.map((group) =>
				SettingsGroup(h, {
					title: group.title,
					children: group.rows.map(([label, keys]) =>
						SettingRow(h, { label, children: [Keys(h, keys)] }).key(label),
					),
				}).key(group.title),
			),
		)
	},
})

// -- Archived tasks and sessions -------------------------------------------------------------------------------------

type TasksRead = Stream.Success<ReturnType<typeof taskTreeTasksStream>>
type SessionsRead = Stream.Success<ReturnType<typeof allSessionsStream>>
type ProjectsRead = Stream.Success<ReturnType<typeof projectsStream>>
type ArchivedProjectsRead = Stream.Success<ReturnType<typeof archivedProjectsStream>>
type ArchivedRows = Stream.Success<ReturnType<typeof archivedSessionsStream>>

export const ArchivedSettingsPageEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

const ArchivedMessage = UiSchema.TaggedEnum({
	ChangedTasks: { read: opaque<TasksRead>() },
	ChangedSessions: { read: opaque<SessionsRead>() },
	ChangedProjects: { read: opaque<ProjectsRead>() },
	ChangedArchivedProjects: { read: opaque<ArchivedProjectsRead>() },
	ChangedWorkspaceProjects: { projects: opaque<WorkspaceProjects>() },
	ChangedFailedSetups: { failed: opaque<ReadonlySet<string>>() },
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedArchivedSessions: { rows: opaque<ArchivedRows>() },
	ClickedTaskLink: { taskId: Schema.String },
	ClickedSessionLink: { sessionId: Schema.String },
	ClickedUnarchiveTask: { taskId: Schema.String },
	ClickedUnarchiveSession: { sessionId: Schema.String },
	SettledUnarchive: { ok: Schema.Boolean, text: Schema.String },
})

const GoToArchivedTask = Command.make(
	'app/minimalist/GoToArchivedTask',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/tasks/$taskId', params: { taskId } }).pipe(Effect.as(Component.noop)),
)

const GoToArchivedSession = Command.make(
	'app/minimalist/GoToArchivedSession',
	{ args: { sessionId: Schema.String } },
	({ sessionId }) => navigate({ to: '/sessions/$sessionId', params: { sessionId } }).pipe(Effect.as(Component.noop)),
)

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

type ArchivedModel = {
	readonly tasks: TasksRead
	readonly sessions: SessionsRead
	readonly projects: ProjectsRead | null
	readonly archivedProjects: ArchivedProjectsRead | null
	readonly workspaceProjects: WorkspaceProjects
	readonly failedSetups: ReadonlySet<string>
	readonly userId: string | null
	readonly archivedSessions: ArchivedRows
}

// `useTaskTree(true)`, built from the reads the Model holds.
const treeOf = (model: ArchivedModel) =>
	buildTaskTree({
		tasks: model.tasks.data ?? [],
		sessions: model.sessions.data ?? [],
		projects: model.projects?.data,
		archivedProjects: model.archivedProjects?.data?.projects,
		projectByTask: model.workspaceProjects.projectByTask,
		failedWorkspaceTasks: model.workspaceProjects.failedWorkspaceTasks,
		setupFailed: model.failedSetups,
		userId: model.userId ?? undefined,
		archived: true,
		scope: 'mine',
		isReady: model.tasks.isReady && model.sessions.isReady && model.projects !== null && !model.projects.isPending,
	})

const unarchiveTask = (taskId: string) =>
	RunAction.make({
		action: () => readApi().client.tasks.archive({ taskId, archived: false, cascadeToSessions: false }),
	})

const unarchiveSession = (sessionId: string) =>
	RunAction.make({ action: () => readApi().client.sessions.update({ sessionId, archived: false }) })

/**
 * Archived tasks, and the sessions in open tasks that were archived on their own, each with an Unarchive button. A toast
 * to show comes back as `RequestedToast`.
 *   ArchivedSettingsPage(h, { props: {}, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const ArchivedSettingsPage = Html.component({
	name: 'MinimalistArchivedSettingsPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		tasks: opaque<TasksRead>(),
		sessions: opaque<SessionsRead>(),
		// Null until the project list has answered, as `isPending` was.
		projects: Schema.NullOr(opaque<ProjectsRead>()),
		archivedProjects: Schema.NullOr(opaque<ArchivedProjectsRead>()),
		workspaceProjects: opaque<WorkspaceProjects>(),
		failedSetups: opaque<ReadonlySet<string>>(),
		userId: Schema.NullOr(Schema.String),
		archivedSessions: opaque<ArchivedRows>(),
		action: ActionState,
	}),
	message: ArchivedMessage,
	events: ArchivedSettingsPageEvents,
	restore: false,
}).make({
	init: () => ({
		tasks: noLiveQueryRead(),
		sessions: noLiveQueryRead(),
		projects: null,
		archivedProjects: null,
		workspaceProjects: {
			projectByTask: new Map<string, string | undefined>(),
			failedWorkspaceTasks: new Set<string>(),
		},
		failedSetups: new Set<string>(),
		userId: null,
		archivedSessions: [],
		action: idleAction,
	}),
	update: {
		ChangedTasks: ($, { read }) => $.evolve({ tasks: read }),
		ChangedSessions: ($, { read }) => $.evolve({ sessions: read }),
		ChangedProjects: ($, { read }) => $.evolve({ projects: read }),
		ChangedArchivedProjects: ($, { read }) => $.evolve({ archivedProjects: read }),
		ChangedWorkspaceProjects: ($, { projects }) => $.evolve({ workspaceProjects: projects }),
		ChangedFailedSetups: ($, { failed }) => $.evolve({ failedSetups: failed }),
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedArchivedSessions: ($, { rows }) => $.evolve({ archivedSessions: rows }),
		ClickedTaskLink: ($, { taskId }) => $.run(GoToArchivedTask.make({ taskId })),
		ClickedSessionLink: ($, { sessionId }) => $.run(GoToArchivedSession.make({ sessionId })),
		ClickedUnarchiveTask: ($, { taskId }) =>
			canRunAction($.model.action)
				? $.evolve({ action: startedAction }).run(
						unarchiveTask(taskId).pipe(
							Command.map((ok) =>
								ArchivedMessage.SettledUnarchive({
									ok,
									text: ok ? 'Task unarchived' : 'Could not unarchive the task. Try again.',
								}),
							),
						),
					)
				: $.model,
		ClickedUnarchiveSession: ($, { sessionId }) =>
			canRunAction($.model.action)
				? $.evolve({ action: startedAction }).run(
						unarchiveSession(sessionId).pipe(
							Command.map((ok) =>
								ArchivedMessage.SettledUnarchive({
									ok,
									text: ok ? 'Session unarchived' : 'Could not unarchive the session. Try again.',
								}),
							),
						),
					)
				: $.model,
		SettledUnarchive: ($, { ok, text }) =>
			$.evolve({ action: settledAction('toast', ok, text) }).emit(
				ArchivedSettingsPageEvents.RequestedToast({ text }),
			),
	},
	subscriptions: ({ model }) => {
		const tasks = model.tasks.data ?? []
		const sessions = model.sessions.data ?? []
		return [
			Subscription.make(
				'tasks',
				taskTreeTasksStream(true).pipe(Stream.map((read) => ArchivedMessage.ChangedTasks({ read }))),
			),
			Subscription.make(
				'sessions',
				allSessionsStream().pipe(Stream.map((read) => ArchivedMessage.ChangedSessions({ read }))),
			),
			Subscription.make(
				'projects',
				projectsStream().pipe(Stream.map((read) => ArchivedMessage.ChangedProjects({ read }))),
			),
			Subscription.make(
				'archived-projects',
				archivedProjectsStream().pipe(Stream.map((read) => ArchivedMessage.ChangedArchivedProjects({ read }))),
			),
			Subscription.make('workspace-projects', [workspaceTaskIdsKey(tasks)], ([key]) =>
				workspaceProjectsStream(key).pipe(
					Stream.map((projects) => ArchivedMessage.ChangedWorkspaceProjects({ projects })),
				),
			),
			Subscription.make('failed-setups', [failedSetupsKey(settingUpTaskIds(sessions))], ([key]) =>
				failedSetupsStream(key).pipe(Stream.map((failed) => ArchivedMessage.ChangedFailedSetups({ failed }))),
			),
			Subscription.make(
				'user',
				browserAuthStream().pipe(
					Stream.map((auth) => auth.user?.id ?? null),
					Stream.changes,
					Stream.map((userId) => ArchivedMessage.ChangedUser({ userId })),
				),
			),
			Subscription.make('archived-sessions', [model.userId], ([userId]) =>
				archivedSessionsStream(userId).pipe(
					Stream.map((rows) => ArchivedMessage.ChangedArchivedSessions({ rows })),
				),
			),
		]
	},
	view: (h, model) => {
		const { groups, standalone, isReady } = treeOf(model)
		const { action } = model
		const tasks = groups
			.flatMap((group) => group.tasks.map((row) => ({ row, project: group.name })))
			.sort((a, b) => b.row.lastActivity - a.row.lastActivity)
		const archivedTaskIds = new Set(tasks.map(({ row }) => row.task.id))
		// Sessions in an archived task come back with it, so only those in open tasks list on their own.
		const sessions = [
			...standalone.map((session) => ({ session, taskName: null as string | null })),
			...model.archivedSessions
				.filter(
					(session) => session.task_id && session.status !== 'draft' && !archivedTaskIds.has(session.task_id),
				)
				.map((session) => ({ session, taskName: session.taskName || 'Untitled task' })),
		].sort((a, b) => toMs(b.session.last_activity_at) - toMs(a.session.last_activity_at))
		if (isReady && tasks.length === 0 && sessions.length === 0) {
			return h.p
				.class('settings-lede')
				.children('Archived tasks and sessions show up here. Archiving keeps every session and file.')
		}
		return h.div.style(PAGE_STYLE).children(
			tasks.length > 0
				? SettingsGroup(h, {
						title: 'Tasks',
						children: tasks.map(({ row, project }) =>
							h.div
								.key(row.task.id)
								.class('srow')
								.children(
									h.a
										.attr('href', hrefOf({ to: '/tasks/$taskId', params: { taskId: row.task.id } }))
										.class('l')
										.on(
											'click',
											(click) =>
												isPlainLeftClick(click)
													? ArchivedMessage.ClickedTaskLink({ taskId: row.task.id })
													: undefined,
											{ preventDefault: true },
										)
										.children(
											h.b.children(row.task.name || 'Untitled task'),
											h.span.children(`${project} · ${formatAgo(row.lastActivity)}`),
										),
									h.button
										.attrs({ type: 'button' })
										.class('btn')
										.disabled(action.pending)
										.on('click', ArchivedMessage.ClickedUnarchiveTask({ taskId: row.task.id }))
										.children('Unarchive'),
								),
						),
					}).key('tasks')
				: null,
			sessions.length > 0
				? SettingsGroup(h, {
						title: 'Sessions',
						children: sessions.map(({ session, taskName }) =>
							h.div
								.key(session.id)
								.class('srow')
								.children(
									h.a
										.attr(
											'href',
											hrefOf({ to: '/sessions/$sessionId', params: { sessionId: session.id } }),
										)
										.class('l')
										.on(
											'click',
											(click) =>
												isPlainLeftClick(click)
													? ArchivedMessage.ClickedSessionLink({ sessionId: session.id })
													: undefined,
											{ preventDefault: true },
										)
										.children(
											h.b.children(sessionName(session)),
											h.span.children(
												`${taskName ? `${taskName} · ` : ''}${formatAgo(toMs(session.last_activity_at))}`,
											),
										),
									h.button
										.attrs({ type: 'button' })
										.class('btn')
										.disabled(action.pending)
										.on('click', ArchivedMessage.ClickedUnarchiveSession({ sessionId: session.id }))
										.children('Unarchive'),
								),
						),
					}).key('sessions')
				: null,
		)
	},
})

// -- Projects opt-in -------------------------------------------------------------------------------------------------

export const ProjectsOptInPageEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

const ProjectsOptInMessage = UiSchema.TaggedEnum({
	ClickedTurnOn: {},
	SucceededEnableProjects: {},
	FailedEnableProjects: {},
})

// The switch moves first; a failed save moves it back.
const EnableProjects = Command.make('app/minimalist/EnableProjects', {}, () =>
	Effect.suspend(() => {
		useSettingsStore.setState({ projectsV2Enabled: true })
		useSettingsStore.getState().markMutationInFlight()
		return mutate(
			readApi().queryClient.auth.user.settings.update.mutationOptions({
				onSuccess: (data) => {
					useSettingsStore.setState({ _lastMutationAt: 0 })
					useSettingsStore.getState().applyServerSettings(data)
				},
				onError: () => {
					useSettingsStore.setState({ _lastMutationAt: 0 })
					useSettingsStore.setState({ projectsV2Enabled: false })
				},
			}),
			{ projectsV2Enabled: true },
		)
	}).pipe(
		Effect.match({
			onSuccess: () => ProjectsOptInMessage.SucceededEnableProjects(),
			onFailure: () => ProjectsOptInMessage.FailedEnableProjects(),
		}),
	),
)

/**
 * Projects need the Projects V2 setting. Instead of pointing at Experiments, say what turning it on does and let the
 * user do it here. A toast to show comes back as `RequestedToast`.
 *   ProjectsOptInPage(h, { props: {}, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const ProjectsOptInPage = Html.component({
	name: 'MinimalistProjectsOptInPage',
	props: Schema.Struct({}),
	model: Schema.Struct({ pending: Schema.Boolean }),
	message: ProjectsOptInMessage,
	events: ProjectsOptInPageEvents,
	restore: false,
}).make({
	init: () => ({ pending: false }),
	update: {
		ClickedTurnOn: ($) => ($.model.pending ? $.model : $.evolve({ pending: true }).run(EnableProjects.make({}))),
		SucceededEnableProjects: ($) => $.evolve({ pending: false }),
		FailedEnableProjects: ($) =>
			$.evolve({ pending: false }).emit(
				ProjectsOptInPageEvents.RequestedToast({ text: 'Could not turn on projects. Try again.' }),
			),
	},
	view: (h, { pending }) =>
		h.div.style(PAGE_STYLE).children(
			h.p
				.key('lede')
				.class('settings-lede')
				.children(
					'A project is one or more repositories and how to set them up. Each task in a project gets its own worktree and branch, so the agent never edits your checkout.',
				),
			SettingsGroup(h, {
				children: [
					SettingRow(h, {
						label: 'Turn on projects',
						description:
							'Once on, projects stay on for you in this organization. Directory tasks keep working.',
						children: [
							h.button
								.attrs({ type: 'button' })
								.class('btn primary')
								.disabled(pending)
								.on('click', ProjectsOptInMessage.ClickedTurnOn())
								.children('Turn on'),
						],
					}).key('turn-on'),
				],
			}).key('group'),
		),
})
