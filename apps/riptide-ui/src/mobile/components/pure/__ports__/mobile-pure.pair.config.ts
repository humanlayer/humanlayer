import type { MobileInputControlTone, MobileInputStatusTone, MobileInputSubmitMode } from '../MobileInput'

export type MobileInputCaseName =
	| 'empty'
	| 'typed'
	| 'pills'
	| 'queue'
	| 'queueEmpty'
	| 'deny'
	| 'attachments'
	| 'controls'
	| 'actionButtons'
	| 'disabled'

export interface MobileInputCase {
	value: string
	statusLabel?: string
	statusTone?: MobileInputStatusTone
	submitMode?: MobileInputSubmitMode
	disabled?: boolean
	submitDisabled?: boolean
	modelLabel?: string
	showEffort?: boolean
	effortLabel?: string
	showFastMode?: boolean
	fastModeEnabled?: boolean
	fastModeDisabled?: boolean
	counter?: string
	infoRow?: string
	controls?: {
		id: string
		label: string
		icon: 'shield' | 'chevrons' | 'skip'
		active?: boolean
		tone?: MobileInputControlTone
	}[]
	actionLabels?: string[]
	attachments?: { id: string; label: string }[]
	pendingUploadCount?: number
	withInterrupt?: boolean
	interruptDisabled?: boolean
	denyMode?: boolean
	commentsCount?: number
}

const CONTROLS: NonNullable<MobileInputCase['controls']> = [
	{ id: 'bypass', label: 'Toggle bypass permissions', icon: 'shield', active: true, tone: 'error' },
	{ id: 'auto-accept', label: 'Toggle auto-accept edits', icon: 'chevrons', active: false, tone: 'warning' },
	{ id: 'auto-advance', label: 'Toggle auto-advance', icon: 'skip', active: true, tone: 'success' },
]

export const mobileInputCase = (name: MobileInputCaseName): MobileInputCase => {
	switch (name) {
		case 'empty':
			return { value: '', modelLabel: 'OPUS', controls: CONTROLS }
		case 'typed':
			return {
				value: 'Patch the JWT expiry bug.',
				statusLabel: 'READY FOR INPUT',
				statusTone: 'success',
				modelLabel: 'OPUS 4.8',
				controls: CONTROLS,
			}
		case 'pills':
			return {
				value: 'Refactor the auth middleware.',
				statusLabel: 'READY FOR INPUT',
				statusTone: 'accent',
				modelLabel: 'SONNET 5',
				showEffort: true,
				effortLabel: 'HIGH',
				showFastMode: true,
				fastModeEnabled: true,
				counter: '84% context',
				infoRow: 'Session exited unexpectedly (code 1)',
			}
		case 'queue':
			return {
				value: 'Queue this after the current bash step finishes.',
				statusLabel: 'RUNNING',
				statusTone: 'warning',
				submitMode: 'queue',
				withInterrupt: true,
				commentsCount: 3,
				showFastMode: true,
				fastModeDisabled: true,
			}
		case 'queueEmpty':
			return {
				value: '',
				statusLabel: 'RUNNING',
				statusTone: 'muted',
				submitMode: 'queue',
				withInterrupt: true,
				interruptDisabled: true,
				commentsCount: 1,
			}
		case 'deny':
			return {
				value: 'Use a different approach.',
				statusLabel: 'TELL CLAUDE WHAT TO DO DIFFERENTLY',
				statusTone: 'error',
				denyMode: true,
				modelLabel: 'OPUS',
			}
		case 'attachments':
			return {
				value: 'Use these mockups for the redesign.',
				attachments: [
					{ id: '@.humanlayer/tasks/eng-1234/mockup.png', label: 'mockup.png' },
					{ id: '@.humanlayer/tasks/eng-1234/notes.md', label: 'notes.md' },
				],
				pendingUploadCount: 2,
			}
		case 'controls':
			return { value: '', statusLabel: 'FAILED', statusTone: 'error', submitDisabled: true, controls: CONTROLS }
		case 'actionButtons':
			return {
				value: 'Ship it.',
				actionLabels: ['Approve', 'Skip'],
				statusTone: 'default',
				statusLabel: 'APPROVAL',
			}
		case 'disabled':
			return { value: 'Locked draft', disabled: true, submitDisabled: true, modelLabel: 'HAIKU 4.5' }
	}
}
