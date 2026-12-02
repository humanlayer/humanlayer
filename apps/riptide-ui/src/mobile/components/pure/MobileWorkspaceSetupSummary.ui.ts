import type { Html } from '@effect/ui/html'
import type { WorkspaceSetupStage } from '@humanlayer/schemas/effect/workspace'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { CircleCheck, CirclePause, LoaderCircle, TriangleAlert } from 'lucide'

type MobileWorkspaceSetupState = 'queued' | 'running' | 'failed' | 'ready' | 'waiting'

export interface MobileWorkspaceSetupSummaryProps {
	readonly state: MobileWorkspaceSetupState
	readonly stage?: WorkspaceSetupStage | undefined
	readonly message?: string | undefined
	readonly hostName?: string | null | undefined
}

const COPY = new Map<MobileWorkspaceSetupState, { title: string; detail: string }>([
	['queued', { title: 'Workspace setup queued', detail: 'The daemon will start repository setup shortly.' }],
	['running', { title: 'Preparing workspace', detail: 'Repository setup is running on your host.' }],
	[
		'failed',
		{
			title: 'Workspace setup failed',
			detail: 'Open this task on desktop to retry, skip, or diagnose the failed step.',
		},
	],
	['ready', { title: 'Workspace ready', detail: 'Repository setup finished.' }],
	[
		'waiting',
		{
			title: 'Session waiting for workspace',
			detail: 'This session will start when the required setup steps finish.',
		},
	],
])

// The lucide-react names and icon data of the React file's `ICONS` table.
const ICONS = {
	queued: ['LoaderCircle', LoaderCircle],
	running: ['LoaderCircle', LoaderCircle],
	failed: ['TriangleAlert', TriangleAlert],
	ready: ['CircleCheck', CircleCheck],
	waiting: ['CirclePause', CirclePause],
} as const

// `MobileWorkspaceSetupSummary(h, { state, stage?, message?, hostName? })`: a status card for workspace setup.
export const MobileWorkspaceSetupSummary = <Msg>(h: Html.H<Msg>, input: MobileWorkspaceSetupSummaryProps) => {
	const { state, stage, message, hostName } = input
	const copy = COPY.get(state)
	const [iconName, iconNode] = ICONS[state]
	return h.div
		.class(
			`mx-4 mt-3 rounded-md border p-3 ${state === 'failed' ? 'border-destructive/50 bg-destructive/5' : 'border-border/70 bg-muted/20'}`,
		)
		.attr('role', state === 'failed' ? 'alert' : 'status')
		.children(
			h.div.class('flex items-start gap-2.5').children(
				Icon(h, iconName, iconNode, {
					class: `mt-0.5 size-4 shrink-0 ${state === 'failed' ? 'text-destructive' : state === 'ready' ? 'text-[var(--terminal-success)]' : 'text-muted-foreground'} ${state === 'running' ? 'animate-spin' : ''}`,
				}),
				h.div
					.class('min-w-0')
					.children(
						h.p.class('text-sm font-medium').children(copy?.title),
						h.p.class('mt-0.5 text-xs text-muted-foreground').children(message ?? copy?.detail),
						(stage || hostName) &&
							h.p
								.class('mt-1 truncate font-mono text-[11px] text-muted-foreground')
								.children(stage?.replaceAll('_', ' '), stage && hostName ? ' · ' : false, hostName),
					),
			),
		)
}
