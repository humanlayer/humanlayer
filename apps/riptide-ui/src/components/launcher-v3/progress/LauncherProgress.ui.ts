import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Check, Clock, SkipForward, X } from 'lucide'

import {
	statusLabels,
	type LauncherProgressOperation,
	type LauncherProgressOperationStatus,
	type LauncherProgressRecovery,
} from './LauncherProgress.shared'

const OperationIcon = <Msg>(h: Html.H<Msg>, status: LauncherProgressOperationStatus) => {
	if (status === 'running') {
		return SyncGridAnimation(h, {
			variant: 'ring',
			synchronized: true,
			size: 'sm',
			class: 'text-[var(--terminal-success)]',
		}).attr('aria-hidden', 'true')
	}
	if (status === 'success') {
		return Icon(h, 'Check', Check, { class: 'size-4 text-[var(--terminal-success)]' })
	}
	if (status === 'error') {
		return Icon(h, 'X', X, { class: 'size-4 text-destructive' })
	}
	if (status === 'skipped') {
		return Icon(h, 'SkipForward', SkipForward, { class: 'size-4 text-muted-foreground' })
	}
	return Icon(h, 'Clock', Clock, { class: 'size-4 text-muted-foreground' })
}

const RecoveryActions = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly recovery: LauncherProgressRecovery
		readonly onRetry: Msg
		readonly onSkip: Msg
		readonly onReset: Msg
	},
) => {
	const { recovery, onRetry, onSkip, onReset } = input
	if (recovery.kind === 'uncertain-persistence') {
		return h.div
			.class('flex flex-wrap gap-2')
			.children(
				Button(h, { size: 'sm', class: 'h-7 text-xs' }).on('click', onRetry).children('Retry'),
				Button(h, { variant: 'outline', size: 'sm', class: 'h-7 text-xs' })
					.on('click', onSkip)
					.children('Skip'),
			)
	}
	return h.div
		.class('flex flex-wrap gap-2')
		.children(
			Button(h, { size: 'sm', class: 'h-7 text-xs' }).on('click', onRetry).children('Retry'),
			Button(h, { variant: 'outline', size: 'sm', class: 'h-7 text-xs' }).on('click', onReset).children('Reset'),
		)
}

// Provider-free launch progress: flat state in, the three recovery clicks out as the caller's messages. Returns null when there is nothing to show.
export const LauncherProgress = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly operations: readonly LauncherProgressOperation[]
		readonly recovery: LauncherProgressRecovery | null
		readonly onRetry: Msg
		readonly onSkip: Msg
		readonly onReset: Msg
	},
) => {
	const { operations, recovery, onRetry, onSkip, onReset } = input
	if (operations.length === 0 && !recovery) {
		return null
	}
	const current =
		operations.find((operation) => operation.status === 'error') ??
		operations.find((operation) => operation.status === 'running') ??
		operations.at(-1)

	return h.section
		.attr('aria-label', 'Launch progress')
		.class(
			'mt-2 flex min-h-7 w-full min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 px-1 font-mono text-xs',
		)
		.children(
			!recovery && current
				? h.div
						.attr('role', 'status')
						.class('flex min-w-0 items-center gap-2 text-muted-foreground')
						.children(
							h.span
								.class('flex size-4 shrink-0 items-center justify-center')
								.children(OperationIcon(h, current.status)),
							h.span.children(
								current.name,
								h.span.class('sr-only').children(` ${statusLabels[current.status]}`),
							),
						)
				: null,
			recovery
				? [
						h.p
							.attr('role', 'alert')
							.class('min-w-0 break-words text-destructive')
							.children(recovery.message),
						RecoveryActions(h, { recovery, onRetry, onSkip, onReset }),
					]
				: null,
		)
}
