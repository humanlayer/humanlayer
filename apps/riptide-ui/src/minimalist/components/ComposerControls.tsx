import { Island } from '@humanlayer/ui/effect-ui/Island'
import { File, X } from 'lucide-react'

import {
	AddButton as AddButtonPort,
	AddButtonEvents,
	ContextMeter as ContextMeterPort,
	ContextMeterEvents,
} from '@/minimalist/components/ComposerControls.ui'
import type { ContextUsage } from '@/minimalist/lib/send'
import type { TicketProvider } from '@/minimalist/lib/tickets'
import type { ComposerAttachments } from '@/minimalist/lib/use-attachments'

/** Chips for the files about to be sent: a thumbnail or file icon, upload state, and remove. */
export function AttachmentChips({ attachments, disabled }: { attachments: ComposerAttachments; disabled: boolean }) {
	return (
		<div className="attachments" aria-live="polite">
			{attachments.files.map((entry) => (
				<div key={entry.id} className="attachment">
					{entry.preview ? (
						<img className="thumb" src={entry.preview} alt="" />
					) : (
						<File className="i sm" strokeWidth={1.6} />
					)}
					<span title={entry.file.name}>{entry.file.name}</span>
					{entry.status === 'uploading' ? <span className="muted">Uploading…</span> : null}
					{entry.status === 'failed' ? (
						<button type="button" onClick={() => attachments.retry(entry)}>
							Retry upload
						</button>
					) : null}
					<button
						type="button"
						aria-label={`Remove ${entry.file.name}`}
						disabled={disabled}
						onClick={() => attachments.remove(entry.id)}
					>
						<X className="i sm" />
					</button>
				</div>
			))}
		</div>
	)
}

/**
 * The `+` button. It picks files, or, where the page takes an issue, opens a menu of files and
 * the issue trackers.
 */
export function AddButton({
	attachments,
	disabled,
	onAddIssue,
	multiplayer,
}: {
	attachments?: ComposerAttachments
	disabled: boolean
	onAddIssue: ((provider: TicketProvider) => void) | undefined
	multiplayer?: { active: boolean; detail: string; disabled: boolean; onSelect: () => void }
}) {
	return (
		<Island
			component={AddButtonPort}
			props={{
				canAttach: attachments !== undefined,
				disabled,
				canAddIssue: onAddIssue !== undefined,
				multiplayer:
					multiplayer === undefined
						? undefined
						: { active: multiplayer.active, detail: multiplayer.detail, disabled: multiplayer.disabled },
			}}
			onEmit={(event) =>
				AddButtonEvents.match(event, {
					RequestedAddFiles: ({ files }) => attachments?.add([...files]),
					RequestedAddIssue: ({ provider }) => onAddIssue?.(provider),
					RequestedMultiplayer: () => multiplayer?.onSelect(),
				})
			}
		/>
	)
}

/**
 * How much of the context window is used, once the agent reports it: quiet below 60%, amber from 80%.
 * Its menu shows the meter and the token counts and offers to compact.
 */
export function ContextMeter({
	usage,
	running,
	disabled,
	onCompact,
}: {
	usage: ContextUsage | null | undefined
	/** Compacting waits for the agent to finish. */
	running: boolean
	disabled: boolean
	onCompact: (() => void) | undefined
}) {
	return (
		<Island
			component={ContextMeterPort}
			props={{ usage: usage ?? null, running, disabled, canCompact: onCompact !== undefined }}
			onEmit={(event) =>
				ContextMeterEvents.match(event, {
					RequestedCompact: () => onCompact?.(),
				})
			}
		/>
	)
}
