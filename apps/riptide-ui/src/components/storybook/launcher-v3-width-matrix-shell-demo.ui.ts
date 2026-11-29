import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { PERMISSION_MODES, type PermissionsMode } from '@humanlayer/ui/constants/permission-modes'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type {
	LauncherAgentProviderOption,
	LauncherAgentSelection,
} from '@/components/launcher-v3/controls/LauncherAgentControl'
import { LauncherAgentControl } from '@/components/launcher-v3/controls/LauncherAgentControl.ui'
import type { LauncherDirectoryControlState } from '@/components/launcher-v3/controls/LauncherDirectoryControl'
import { LauncherDirectoryControl } from '@/components/launcher-v3/controls/LauncherDirectoryControl.ui'
import type { LauncherHostOption } from '@/components/launcher-v3/controls/LauncherHostControl'
import { LauncherHostControl } from '@/components/launcher-v3/controls/LauncherHostControl.ui'
import { LauncherPermissionControl } from '@/components/launcher-v3/controls/LauncherPermissionControl.ui'
import { LauncherIdentity } from '@/components/launcher-v3/identity/LauncherIdentity.ui'
import {
	LauncherTrayView,
	LauncherV3Submit,
	LauncherV3View,
	LauncherWorkflowSummary,
} from '@/components/launcher-v3/LauncherV3View.ui'
import { LauncherProgress } from '@/components/launcher-v3/progress/LauncherProgress.ui'
import { LauncherPrompt } from '@/components/launcher-v3/prompt/LauncherPrompt.ui'
import type { LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'

type LauncherPromptValue = LauncherV3FormValues['prompt']

const WIDTHS = Array.from({ length: 14 }, (_, index) => 300 + index * 50)

const HOSTS = [
	{ id: 'local', label: 'Dexters MacBook Pro', isLocal: true },
	{ id: 'remote', label: 'Remote development host', isLocal: false },
] as const satisfies readonly LauncherHostOption[]

const AGENT_OPTIONS = [
	{
		agent: 'claude',
		agentLabel: 'Claude Code',
		provider: 'anthropic',
		models: [
			{
				value: 'opus',
				label: 'OPUS',
				effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
				defaultEffort: 'high',
			},
			{ value: 'sonnet', label: 'SONNET', effortLevels: ['low', 'medium', 'high'], defaultEffort: 'high' },
		],
	},
	{
		agent: 'codelayer',
		agentLabel: 'Codex',
		provider: 'codex',
		models: [
			{
				value: 'gpt-5.6-sol',
				label: 'GPT-5.6 Sol',
				effortLevels: ['low', 'medium', 'high'],
				defaultEffort: 'medium',
			},
		],
	},
] as const satisfies readonly LauncherAgentProviderOption[]

const RECENT_DIRECTORIES = ['/Users/dex/wt/syncopate/core-1725-inline-composer', '/Users/dex/repos/syncopate'] as const

const DIRECTORY_STATE: LauncherDirectoryControlState = {
	status: 'ready',
	useFilesystem: false,
	recentDirectories: RECENT_DIRECTORIES,
	projects: [],
}

const DirectoryShellDemoMessage = UiSchema.TaggedEnum({
	RequestedOpenDirectory: {},
	RequestedCloseDirectory: {},
	UpdatedDirectorySearch: { value: Schema.String },
	PickedDirectory: { value: Schema.String },
})

const DirectoryShellDemoEvents = UiSchema.TaggedEnum({
	ChangedDirectory: { value: Schema.String },
})

// The demo's own state for the palette: React held `open` and `searchValue` in this wrapper, one pair per drawn copy.
const LauncherDirectoryControlShellDemo = Html.component({
	name: 'LauncherDirectoryControlShellDemo',
	props: Schema.Struct({ value: Schema.String }),
	model: Schema.Struct({ open: Schema.Boolean, searchValue: Schema.String }),
	message: DirectoryShellDemoMessage,
	events: DirectoryShellDemoEvents,
}).make({
	init: () => ({ open: false, searchValue: '' }),
	update: {
		RequestedOpenDirectory: ($) => $.evolve({ open: true }),
		// The palette's own close ran `changeOpen(false)`, then its `onBlur` with the search it held before the clear.
		RequestedCloseDirectory: ($) => {
			const closed = $.evolve({ open: false, searchValue: '' })
			return $.model.searchValue === ''
				? closed
				: closed.emit(DirectoryShellDemoEvents.ChangedDirectory({ value: $.model.searchValue }))
		},
		UpdatedDirectorySearch: ($, { value }) => $.evolve({ searchValue: value }),
		PickedDirectory: ($, { value }) =>
			$.evolve({ open: false, searchValue: '' }).emit(DirectoryShellDemoEvents.ChangedDirectory({ value })),
	},
	view: (h, model) =>
		LauncherDirectoryControl(h, {
			props: {
				state: DIRECTORY_STATE,
				value: h.props.value,
				searchValue: model.searchValue,
				selectedProject: null,
				open: model.open,
			},
			onEmit: {
				RequestedOpen: () => DirectoryShellDemoMessage.RequestedOpenDirectory(),
				RequestedClose: () => DirectoryShellDemoMessage.RequestedCloseDirectory(),
				UpdatedSearch: ({ value }) => DirectoryShellDemoMessage.UpdatedDirectorySearch({ value }),
				Confirmed: ({ value }) => DirectoryShellDemoMessage.PickedDirectory({ value }),
				Blurred: () => undefined,
				RequestedPickDirectory: () => undefined,
				PickedRecent: ({ value }) => DirectoryShellDemoMessage.PickedDirectory({ value }),
				PickedProject: () => undefined,
				RequestedCreateProject: () => undefined,
			},
		}),
})

const ComposerMessage = UiSchema.TaggedEnum({
	UpdatedPrompt: { value: opaque<LauncherPromptValue>() },
	UpdatedTitle: { value: Schema.String },
	UpdatedSlug: { value: Schema.String },
	PickedHost: { hostId: Schema.String },
	ChangedDirectory: { value: Schema.String },
	SelectedAgentSettings: { selection: opaque<LauncherAgentSelection>() },
	ChangedFastMode: { enabled: Schema.Boolean },
	PickedPermissionsMode: { mode: Schema.Literals(PERMISSION_MODES) },
	SubmittedForm: {},
	ClickedRetryProgress: {},
	ClickedSkipProgress: {},
	ClickedResetProgress: {},
})

// One composer of the matrix. `idPrefix` keeps the ids of its menus apart from the other composers on the page.
export const LauncherV3ComposerShellDemo = Html.component({
	name: 'LauncherV3ComposerShellDemo',
	props: Schema.Struct({ idPrefix: Schema.String }),
	model: Schema.Struct({
		prompt: opaque<LauncherPromptValue>(),
		title: Schema.String,
		slug: Schema.String,
		hostId: Schema.NullOr(Schema.String),
		directory: Schema.String,
		agentSelection: opaque<LauncherAgentSelection>(),
		fastMode: Schema.Boolean,
		permissionsMode: Schema.Literals(PERMISSION_MODES),
	}),
	message: ComposerMessage,
}).make({
	init: () => ({
		prompt: null,
		title: 'Improve the V3 task composer',
		slug: 'improve-v3-task-composer',
		hostId: 'local',
		directory: RECENT_DIRECTORIES[0],
		agentSelection: { agent: 'claude', provider: 'anthropic', model: 'opus', effort: 'high' } as const,
		fastMode: false,
		permissionsMode: 'auto' as PermissionsMode,
	}),
	update: {
		UpdatedPrompt: ($, { value }) => $.evolve({ prompt: value }),
		UpdatedTitle: ($, { value }) => $.evolve({ title: value }),
		UpdatedSlug: ($, { value }) => $.evolve({ slug: value }),
		PickedHost: ($, { hostId }) => $.evolve({ hostId }),
		ChangedDirectory: ($, { value }) => $.evolve({ directory: value }),
		SelectedAgentSettings: ($, { selection }) => $.evolve({ agentSelection: selection }),
		ChangedFastMode: ($, { enabled }) => $.evolve({ fastMode: enabled }),
		PickedPermissionsMode: ($, { mode }) => $.evolve({ permissionsMode: mode }),
		SubmittedForm: ($) => $.model,
		ClickedRetryProgress: ($) => $.model,
		ClickedSkipProgress: ($) => $.model,
		ClickedResetProgress: ($) => $.model,
	},
	view: (h, model) => {
		const { idPrefix } = h.props
		const permission = (key: string) =>
			LauncherPermissionControl(h, {
				key,
				props: {
					permissionsMode: model.permissionsMode,
					unavailableReasons: {},
					idPrefix: `${idPrefix}-${key}`,
				},
				onEmit: {
					Picked: ({ mode }) => ComposerMessage.PickedPermissionsMode({ mode }),
					Blurred: () => undefined,
				},
			})
		const host = (key: string) =>
			LauncherHostControl(h, {
				key,
				props: {
					state: { status: 'available', hosts: HOSTS },
					selectedHostId: model.hostId,
					isDesktopApp: true,
				},
				onEmit: {
					Picked: ({ hostId }) => ComposerMessage.PickedHost({ hostId }),
					RequestedOpenDaemonSettings: () => undefined,
					RequestedLaunchDesktopApp: () => undefined,
					RequestedDownloadDesktopApp: () => undefined,
					Blurred: () => undefined,
				},
			})
		const directory = (key: string) =>
			LauncherDirectoryControlShellDemo(h, {
				key,
				props: { value: model.directory },
				onEmit: { ChangedDirectory: ({ value }) => ComposerMessage.ChangedDirectory({ value }) },
			})

		return h.form
			.attr('aria-label', 'Launcher V3 width demo')
			.on('submit', ComposerMessage.SubmittedForm(), {
				preventDefault: true,
			})
			.children(
				LauncherV3View(h, {
					identity: LauncherIdentity(h, {
						props: { title: model.title, slug: model.slug, generating: false },
						onEmit: {
							UpdatedTitle: ({ value }) => ComposerMessage.UpdatedTitle({ value }),
							BlurredTitle: () => undefined,
							UpdatedSlug: ({ value }) => ComposerMessage.UpdatedSlug({ value }),
							BlurredSlug: () => undefined,
						},
					}),
					prompt: LauncherPrompt(h, {
						props: { prompt: model.prompt, submittable: true },
						onEmit: {
							ChangedPrompt: ({ value }) => ComposerMessage.UpdatedPrompt({ value }),
							BlurredPrompt: () => undefined,
							PastedFiles: () => undefined,
							RequestedSubmit: () => undefined,
						},
					}),
					agent: LauncherAgentControl(h, {
						props: {
							...model.agentSelection,
							options: AGENT_OPTIONS,
							fastMode: model.fastMode,
							fastModeSupported: true,
							idPrefix: `${idPrefix}-agent`,
						},
						onEmit: {
							SelectedAgentSettings: ({ agent, provider, model: picked, effort }) =>
								ComposerMessage.SelectedAgentSettings({
									selection: { agent, provider, model: picked, effort },
								}),
							ChangedFastMode: ({ enabled }) => ComposerMessage.ChangedFastMode({ enabled }),
							Blurred: () => undefined,
						},
					}),
					tray: LauncherTrayView(h, {
						props: { keys: ['permission', 'host', 'directory', 'workflow'] },
						slots: {
							permission: permission('permission'),
							'overflow-permission': permission('overflow-permission'),
							host: host('host'),
							'overflow-host': host('overflow-host'),
							directory: directory('directory'),
							'overflow-directory': directory('overflow-directory'),
							workflow: LauncherWorkflowSummary(h),
							'overflow-workflow': LauncherWorkflowSummary(h),
							submit: LauncherV3Submit(h),
						},
					}),
					progress: LauncherProgress(h, {
						operations: [],
						recovery: null,
						onRetry: ComposerMessage.ClickedRetryProgress(),
						onSkip: ComposerMessage.ClickedSkipProgress(),
						onReset: ComposerMessage.ClickedResetProgress(),
					}),
				}),
			)
	},
})

const MatrixMessage = UiSchema.TaggedEnum({ Touched: {} })

// The page of composers, one per width: `LauncherV3WidthMatrixShellDemo(h, { props: {} })`.
export const LauncherV3WidthMatrixShellDemo = Html.component({
	name: 'LauncherV3WidthMatrixShellDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: MatrixMessage,
}).make({
	init: () => ({}),
	update: { Touched: ($) => $.model },
	view: (h) =>
		h.div.class('h-screen w-full overflow-auto bg-background text-foreground').children(
			h.div.class('min-w-max space-y-10 p-6').children(
				WIDTHS.map((width) =>
					h.section
						.key(String(width))
						.attr('aria-label', `${width}px composer`)
						.style({ width: `${width}px` })
						.children(
							h.p.class('mb-2 font-mono text-xs text-muted-foreground').children(`${width}px`),
							h.div.class('h-[560px] overflow-hidden border border-border').children(
								LauncherV3ComposerShellDemo(h, {
									key: String(width),
									props: { idPrefix: `launcher-width-${width}` },
								}),
							),
						),
				),
			),
		),
})
