import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { QueryObserverResult } from '@tanstack/react-query'
import { Effect, Option, Schema, Stream } from 'effect'
import { Copy } from 'lucide'
import { toast } from 'sonner'

import { apiQueryStream, mutate, queryStream, readQueryClient } from '@/effect-ui/query.ui'
import { useDiagnosticStore } from '@/hooks/stores/diagnosticStore'
import { networkStatusStream, readNetworkStatus } from '@/hooks/useNetworkStatus.ui'
import { checkClaudeInstalled, updateClaudeCode } from '@/integrations/desktop/diagnostics'
import { type ClaudeCheckResult, fetchLatestClaudeVersion } from '@/integrations/tauri/claude-diagnostics'
import { isDesktop } from '@/lib/utils'

const CLAUDE_INSTALL_CMD = 'curl -fsSL https://claude.ai/install.sh | bash'
const BREW_REMEDIATION_CMD = `brew uninstall claude-code 2>/dev/null; ${CLAUDE_INSTALL_CMD}`
const NPM_REMEDIATION_CMD = `npm uninstall -g @anthropic-ai/claude-code 2>/dev/null; ${CLAUDE_INSTALL_CMD}`
const BUN_REMEDIATION_CMD = `bun remove -g @anthropic-ai/claude-code 2>/dev/null; ${CLAUDE_INSTALL_CMD}`

const REMEDIATION_INSTALLATION_SOURCES = ['homebrew', 'npm', 'bun'] as const
const RemediationInstallationSource = Schema.Literals(REMEDIATION_INSTALLATION_SOURCES)

const REMEDIATION_CMDS = new Map<(typeof REMEDIATION_INSTALLATION_SOURCES)[number], string>([
	['homebrew', BREW_REMEDIATION_CMD],
	['npm', NPM_REMEDIATION_CMD],
	['bun', BUN_REMEDIATION_CMD],
])

const ENV_VARS = [
	['VITE_PUBLIC_BUILD_VERSION', import.meta.env.VITE_PUBLIC_BUILD_VERSION],
	['VITE_PUBLIC_RIPTIDE_API_ORIGIN', import.meta.env.VITE_PUBLIC_RIPTIDE_API_ORIGIN],
	['VITE_PUBLIC_WORKOS_CLIENT_ID', import.meta.env.VITE_PUBLIC_WORKOS_CLIENT_ID],
	['VITE_PUBLIC_SYNC_ORIGIN', import.meta.env.VITE_PUBLIC_SYNC_ORIGIN],
	['VITE_PUBLIC_BILLING_ENFORCEMENT_ENABLED', import.meta.env.VITE_PUBLIC_BILLING_ENFORCEMENT_ENABLED],
	['DEV', import.meta.env.DEV],
	['MODE', import.meta.env.MODE],
	['PROD', import.meta.env.PROD],
	['BASE_URL', import.meta.env.BASE_URL],
] as const

interface DiagnosticsData {
	readonly result: ClaudeCheckResult
	readonly latestVersion: string | null
}

const diagnosticsFetchOptions = {
	queryKey: ['claude-diagnostics'],
	queryFn: async (): Promise<DiagnosticsData> => {
		const [result, latestVersion] = await Promise.all([
			checkClaudeInstalled(),
			fetchLatestClaudeVersion().catch(() => null),
		])
		return { result, latestVersion }
	},
	retry: false,
	networkMode: 'always' as const,
}

// `refetch()` of the manual query: joins the fetch in flight, and a failure lands in the query's error state.
const refetchDiagnostics = () =>
	readQueryClient()
		.fetchQuery({ ...diagnosticsFetchOptions, staleTime: 0 })
		.then(
			() => undefined,
			() => undefined,
		)

const userInfoStream = () => apiQueryStream((api) => api.queryClient.auth.user.info.queryOptions())
type UserInfoResult = Stream.Success<ReturnType<typeof userInfoStream>>
type DiagnosticsResult = QueryObserverResult<DiagnosticsData>

const UpdateStatus = Schema.Literals(['idle', 'pending', 'succeeded'])

export const DiagnosticsSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedUserInfo: { userInfo: opaque<UserInfoResult>() },
	ChangedDiagnostics: { diagnostics: opaque<DiagnosticsResult>() },
	ChangedNetworkStatus: { status: Schema.Literals(['online', 'offline']) },
	ChangedTraceEnabled: { enabled: Schema.Boolean },
	ToggledTrace: { checked: Schema.Boolean },
	ClickedRunDiagnostics: {},
	ClickedUpdateClaude: {},
	ClickedCopyCommand: { command: Schema.String },
	SucceededUpdateClaude: {},
	FailedUpdateClaude: {},
})

export const RunDiagnostics = Command.make('app/settings/RunDiagnostics', {}, () =>
	Effect.promise(refetchDiagnostics).pipe(Effect.as(Component.noop)),
)

export const UpdateClaude = Command.make('app/settings/UpdateClaudeCode', {}, () =>
	mutate(
		{
			mutationFn: updateClaudeCode,
			networkMode: 'always',
			onSuccess: () => {
				toast.success('Claude Code successfully updated')
				// Refresh the diagnostics so the displayed installed version reflects the update.
				void refetchDiagnostics()
			},
			onError: (err) => toast.error(err instanceof Error ? err.message : String(err)),
		},
		undefined,
	).pipe(
		Effect.match({
			onSuccess: () => DiagnosticsSettingsSectionMessage.SucceededUpdateClaude(),
			onFailure: () => DiagnosticsSettingsSectionMessage.FailedUpdateClaude(),
		}),
	),
)

// `useCopyToClipboard` then the toast: the toast shows whether or not the clipboard accepted the text.
const CopyCommand = Command.make(
	'app/settings/CopyRemediationCommand',
	{ args: { command: Schema.String } },
	({ command }) =>
		Effect.promise(() => navigator.clipboard.writeText(command).catch(() => undefined)).pipe(
			Effect.tap(() => Effect.sync(() => toast.success('Copied to clipboard'))),
			Effect.as(Component.noop),
		),
)

const WriteTraceEnabled = Command.make(
	'app/settings/WriteArtifactSidePanelTrace',
	{ args: { enabled: Schema.Boolean } },
	({ enabled }) =>
		Effect.sync(() => useDiagnosticStore.getState().setArtifactSidePanelTraceEnabled(enabled)).pipe(
			Effect.as(Component.noop),
		),
)

const SectionHeading = <Msg>(h: Html.H<Msg>, text: string) =>
	h.h3.class('text-sm font-semibold mb-2 text-muted-foreground').children(text)

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

const envValue = <Msg>(h: Html.H<Msg>, value: string | boolean | undefined) => {
	if (value === undefined) {
		return h.span.class('text-muted-foreground/50').children('undefined')
	}
	if (value === '') {
		return h.span.class('text-muted-foreground/50').children('(empty)')
	}
	return String(value)
}

const DiagnosticsSettingsSectionDef = Html.component({
	name: 'DiagnosticsSettingsSection',
	model: Schema.Struct({
		userInfo: opaque<UserInfoResult | null>(),
		diagnostics: opaque<DiagnosticsResult | null>(),
		networkStatus: Schema.Literals(['online', 'offline']),
		traceEnabled: Schema.Boolean,
		updateStatus: UpdateStatus,
	}),
	message: DiagnosticsSettingsSectionMessage,
})

// The diagnostics page. `DiagnosticsSettingsSection(h, { props: {} })`.
export const DiagnosticsSettingsSection = DiagnosticsSettingsSectionDef.make({
	init: () => ({
		userInfo: null,
		diagnostics: null,
		networkStatus: readNetworkStatus(),
		traceEnabled: useDiagnosticStore.getState().artifactSidePanelTraceEnabled,
		updateStatus: 'idle' as const,
	}),
	update: {
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ChangedDiagnostics: ($, { diagnostics }) => $.evolve({ diagnostics }),
		ChangedNetworkStatus: ($, { status }) => $.evolve({ networkStatus: status }),
		ChangedTraceEnabled: ($, { enabled }) => $.evolve({ traceEnabled: enabled }),
		ToggledTrace: ($, { checked }) =>
			$.evolve({ traceEnabled: checked }).run(WriteTraceEnabled.make({ enabled: checked })),
		// Clear a previous update's success state so the button re-enables if the fresh diagnostics still show an outdated version.
		ClickedRunDiagnostics: ($) => $.evolve({ updateStatus: 'idle' }).run(RunDiagnostics.make({})),
		ClickedUpdateClaude: ($) => $.evolve({ updateStatus: 'pending' }).run(UpdateClaude.make({})),
		ClickedCopyCommand: ($, { command }) => $.run(CopyCommand.make({ command })),
		SucceededUpdateClaude: ($) => $.evolve({ updateStatus: 'succeeded' }),
		FailedUpdateClaude: ($) => $.evolve({ updateStatus: 'idle' }),
	},
	subscriptions: () => [
		Subscription.make(
			'user-info',
			userInfoStream().pipe(
				Stream.map((userInfo) => DiagnosticsSettingsSectionMessage.ChangedUserInfo({ userInfo })),
			),
		),
		Subscription.make(
			'diagnostics',
			queryStream({ ...diagnosticsFetchOptions, enabled: false }).pipe(
				Stream.map((diagnostics) => DiagnosticsSettingsSectionMessage.ChangedDiagnostics({ diagnostics })),
			),
		),
		Subscription.make(
			'network',
			networkStatusStream().pipe(
				Stream.map((status) => DiagnosticsSettingsSectionMessage.ChangedNetworkStatus({ status })),
			),
		),
		Subscription.make(
			'trace',
			zustandStream(useDiagnosticStore, (state) => state.artifactSidePanelTraceEnabled).pipe(
				Stream.map((enabled) => DiagnosticsSettingsSectionMessage.ChangedTraceEnabled({ enabled })),
			),
		),
	],
	view: (h, { userInfo, diagnostics, networkStatus, traceEnabled, updateStatus }) => {
		const userInfoContent = () => {
			if (userInfo === null || userInfo.isLoading) {
				return [h.p.class('text-muted-foreground').children('Loading…')]
			}
			if (userInfo.error) {
				return [h.p.class('text-destructive').children(`Error: ${userInfo.error.message}`)]
			}
			if (userInfo.data) {
				const row = (name: string, value: string) =>
					h.div
						.class('flex justify-between')
						.children(
							h.span.class('text-muted-foreground').children(`${name}:`),
							h.span.class('text-foreground').children(value),
						)
				return [
					row('userId', userInfo.data.userId),
					row('workosOrganizationId', userInfo.data.workosOrganizationId),
					row('organizationId', userInfo.data.organizationId),
				]
			}
			return [h.p.class('text-muted-foreground').children('No data')]
		}

		const isNative = isDesktop()
		const diagnosticsIsError = diagnostics?.isError === true
		const diagnosticsIsFetching = diagnostics?.isFetching === true
		const diagnosticsResult = diagnosticsIsError ? null : (diagnostics?.data?.result ?? null)
		const latestVersion = diagnosticsIsError ? null : (diagnostics?.data?.latestVersion ?? null)
		const diagnosticsError = diagnostics?.error ? errorMessage(diagnostics.error) : null
		const remediationInstallationSource = Option.getOrUndefined(
			Schema.decodeUnknownOption(RemediationInstallationSource)(diagnosticsResult?.installation_source),
		)
		const remediationCmd =
			remediationInstallationSource === undefined
				? undefined
				: REMEDIATION_CMDS.get(remediationInstallationSource)
		const installedVersion = diagnosticsResult?.version.split(' ')[0]

		const detailRow = (label: string, value: string, valueClass: string, title?: string) =>
			h.div
				.class('flex justify-between')
				.children(
					h.span.class('text-muted-foreground').children(label),
					title === undefined
						? h.span.class(valueClass).children(value)
						: h.span.class(valueClass).attr('title', title).children(value),
				)

		const remediation = () => {
			if (diagnosticsResult === null || diagnosticsResult.is_recommended) {
				return undefined
			}
			if (remediationCmd !== undefined) {
				return h.div.class('rounded-md border border-yellow-500/50 bg-yellow-500/10 p-2 text-xs').children(
					h.p
						.class('font-medium text-yellow-600 dark:text-yellow-400')
						.children('Using the native installer is recommended by Anthropic'),
					h.p
						.class('text-muted-foreground mt-1')
						.children(
							`Run the following to (1) uninstall the ${diagnosticsResult.installation_source} version and (2) reinstall via the native installer:`,
						),
					h.div.class('relative group mt-1 rounded bg-muted px-2 py-1 font-mono break-all').children(
						remediationCmd,
						Button(h, {
							variant: 'ghost',
							size: 'icon',
							class: 'absolute top-1 right-1 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity',
						})
							.on(
								'click',
								DiagnosticsSettingsSectionMessage.ClickedCopyCommand({ command: remediationCmd }),
							)
							.attr('aria-label', 'Copy command to clipboard')
							.children(Icon(h, 'Copy', Copy, { class: 'h-3 w-3' })),
					),
				)
			}
			return h.div
				.class('rounded-md border border-yellow-500/50 bg-yellow-500/10 p-2 text-xs')
				.children(
					h.p
						.class('font-medium text-yellow-600 dark:text-yellow-400')
						.children('Non-recommended installation detected'),
					h.p
						.class('text-muted-foreground mt-1')
						.children(
							`Claude Code was installed via ${diagnosticsResult.installation_source} (${diagnosticsResult.path}). For automatic updates and best compatibility, reinstall using the native installer from https://code.claude.com/docs/en/overview`,
						),
				)
		}

		const showUpdate =
			diagnosticsResult !== null &&
			diagnosticsResult.installation_source === 'native' &&
			latestVersion !== null &&
			installedVersion !== latestVersion

		const nativeContent = () => [
			h.div.class('flex items-center gap-2').children(
				Button(h, { variant: 'outline', size: 'sm' })
					.on('click', DiagnosticsSettingsSectionMessage.ClickedRunDiagnostics())
					.disabled(diagnosticsIsFetching)
					.children(
						diagnosticsIsFetching
							? SyncGridAnimation(h, { variant: 'snake', size: 'sm', speed: 120, class: 'mr-2' })
							: undefined,
						'Run Diagnostics',
					),
				showUpdate
					? Button(h, { variant: 'outline', size: 'sm' })
							.on('click', DiagnosticsSettingsSectionMessage.ClickedUpdateClaude())
							.disabled(updateStatus !== 'idle')
							.children(
								updateStatus === 'pending'
									? SyncGridAnimation(h, { variant: 'snake', size: 'sm', speed: 120, class: 'mr-2' })
									: undefined,
								'Update Claude Code',
							)
					: undefined,
			),
			diagnosticsResult
				? h.div
						.class('font-mono text-xs space-y-1')
						.children(
							detailRow(
								'path:',
								diagnosticsResult.path,
								'text-foreground truncate ml-4',
								diagnosticsResult.path,
							),
							detailRow('installed version:', installedVersion ?? '', 'text-foreground'),
							latestVersion && installedVersion !== latestVersion
								? detailRow('latest version:', latestVersion, 'text-foreground')
								: undefined,
							detailRow('install method:', diagnosticsResult.installation_source, 'text-foreground'),
						)
				: undefined,
			remediation(),
			diagnosticsError ? h.p.class('font-mono text-xs text-destructive').children(diagnosticsError) : undefined,
		]

		return h.div.class('space-y-6').children(
			h.section.children(
				SectionHeading(h, 'Artifact Viewer'),
				h.div.class('bg-muted/50 rounded-md p-3').children(
					h.div.class('flex items-center justify-between gap-4').children(
						h.p.class('text-sm font-medium').children('Artifact side-panel tracing'),
						Switch(h, {
							checked: traceEnabled,
							onCheckedChange: (checked) => DiagnosticsSettingsSectionMessage.ToggledTrace({ checked }),
						}).attr('aria-label', 'Artifact side-panel tracing'),
					),
				),
			),
			h.section.children(
				SectionHeading(h, 'Claude Code'),
				h.div
					.class('bg-muted/50 rounded-md p-3 space-y-3')
					.children(
						isNative
							? nativeContent()
							: h.p
									.class('font-mono text-xs text-muted-foreground')
									.children('Claude Code diagnostics require the native app.'),
					),
			),
			h.section.children(
				SectionHeading(h, 'User Info'),
				h.div.class('bg-muted/50 rounded-md p-3 font-mono text-xs space-y-1').children(userInfoContent()),
			),
			h.section.children(
				SectionHeading(h, 'Environment Variables'),
				h.div.class('bg-muted/50 rounded-md p-3 font-mono text-xs space-y-1').children(
					ENV_VARS.map(([key, value]) =>
						h.div
							.key(key)
							.class('flex justify-between gap-4')
							.children(
								h.span.class('text-muted-foreground shrink-0').children(`${key}:`),
								h.span
									.class('text-foreground truncate')
									.attr('title', String(value ?? 'undefined'))
									.children(envValue(h, value)),
							),
					),
				),
			),
			h.section.children(
				SectionHeading(h, 'Log Paths'),
				h.div
					.class('bg-muted/50 rounded-md p-3 font-mono text-xs')
					.children(
						h.p
							.class('text-muted-foreground')
							.children('Log path information will be available when connected to daemon.'),
					),
			),
			h.section.children(
				SectionHeading(h, 'Network'),
				h.div
					.class('bg-muted/50 rounded-md p-3 font-mono text-xs space-y-1')
					.children(
						h.div
							.class('flex justify-between')
							.children(
								h.span.class('text-muted-foreground').children('status:'),
								h.span
									.class(networkStatus === 'online' ? 'text-green-500' : 'text-destructive')
									.children(networkStatus),
							),
					),
			),
		)
	},
})
