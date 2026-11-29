import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'

import { WiredToolResultModal } from '../WiredToolResultModal'
import { WiredToolResultModal as WiredToolResultModalPort } from '../WiredToolResultModal.ui'

const meta = { title: 'Ports/WiredToolResultModal', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The modal reads the hotkey scopes of the nearest provider: the Island's tree reads them from the bridge, so the provider's context is published over the preview's.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: React.ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		{children}
	</HotkeysProvider>
)

const base = { sessionId: 's1', createdAt: new Date(0) } as const

const call = (toolName: string, input: object, isCompleted = true): ConversationEvent => ({
	...base,
	id: 'call',
	eventType: 'tool_call',
	toolName,
	toolInputJson: JSON.stringify(input),
	isCompleted,
})

const result = (content: string): ConversationEvent => ({
	...base,
	id: 'result',
	eventType: 'tool_result',
	toolResultContent: content,
})

interface Variant {
	readonly toolCall: ConversationEvent | null
	readonly toolResult: ConversationEvent | null
	readonly canOpenFile: boolean
}

const BASH: Variant = {
	toolCall: call('Bash', { command: 'bun test', description: 'Run the tests' }),
	toolResult: result('2 failed\nexit code: 1'),
	canOpenFile: true,
}
const EDIT: Variant = {
	toolCall: call('Edit', { file_path: '/repo/src/a.ts', old_string: 'const a = 1\n', new_string: 'const a = 2\n' }),
	toolResult: result('ok'),
	canOpenFile: true,
}
const IN_PROGRESS: Variant = {
	toolCall: call('Write', { file_path: '/repo/src/b.ts', content: 'export const b = 1\n' }, false),
	toolResult: null,
	canOpenFile: false,
}
const CLOSED: Variant = { toolCall: null, toolResult: null, canOpenFile: true }

const withReact = (variant: Variant): Story => ({
	render: () => (
		<Scoped>
			<WiredToolResultModal
				toolCall={variant.toolCall}
				toolResult={variant.toolResult}
				workingDir="/repo"
				onClose={noop}
				onOpenFile={variant.canOpenFile ? noop : undefined}
			/>
		</Scoped>
	),
})

const withPort = (variant: Variant): Story => ({
	render: () => (
		<Scoped>
			<Island
				component={WiredToolResultModalPort}
				props={{
					toolCall: variant.toolCall,
					toolResult: variant.toolResult,
					workingDir: '/repo',
					canOpenFile: variant.canOpenFile,
				}}
				onEmit={noop}
			/>
		</Scoped>
	),
})

export const ReactBash = withReact(BASH)
export const PortBash = withPort(BASH)
export const ReactEdit = withReact(EDIT)
export const PortEdit = withPort(EDIT)
export const ReactInProgress = withReact(IN_PROGRESS)
export const PortInProgress = withPort(IN_PROGRESS)
export const ReactClosed = withReact(CLOSED)
export const PortClosed = withPort(CLOSED)
