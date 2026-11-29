import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { HotkeyScopesBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'

import { SendCommentsSplitButton } from '../SendCommentsSplitButton'
import { SendCommentsSplitButton as SendCommentsSplitButtonPort } from '../SendCommentsSplitButton.ui'

const meta = { title: 'Ports/SendCommentsSplitButton', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ARTIFACT_ID = 'artifact-1'
const noop = () => {}

function collectionOf<Row extends { id: string }>(rows: Row[]) {
	return createCollection<Row, string>({
		id: `send-comments-${crypto.randomUUID()}`,
		getKey: (row) => row.id,
		startSync: true,
		sync: {
			sync: ({ begin, write, commit, markReady }) => {
				begin()
				for (const row of rows) {
					write({ type: 'insert', value: row })
				}
				commit()
				markReady()
			},
		},
	})
}

const comment = (id: string) => ({
	id,
	artifact_id: ARTIFACT_ID,
	content_text: `Comment ${id}`,
	is_resolved: false,
	is_deleted: false,
	reply_to_comment_id: null,
	anchor_json: null,
	created_by_user_id: 'user-1',
	commented_upon_block_text: 'A block of the plan',
	previous_block_text: null,
	next_block_text: null,
})

// What the button reads of the sync context and of its internals, and the selected artifact it follows.
function useStaged() {
	const [staged] = useState(() => {
		useArtifactViewerStore.setState({ selectedArtifactId: ARTIFACT_ID })
		return {
			sync: {
				artifactCommentsCollection: collectionOf([comment('c1'), comment('c2')]),
				artifactsCollection: collectionOf([{ id: ARTIFACT_ID, file_name: 'plan.md', content: '' }]),
				artifactsMetadataCollection: collectionOf([]),
			},
			internal: { confirmTx: { artifactComments: noop } },
		}
	})
	return staged
}

function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Frame = ({ children }: { children: ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		<div className="flex h-[200px] w-[480px] items-start justify-end gap-2 border p-2">{children}</div>
	</HotkeysProvider>
)

interface Variant {
	readonly isNarrow: boolean
	readonly disabled: boolean
}

const withReact = ({ isNarrow, disabled }: Variant): Story => ({
	render: function Render() {
		const { sync, internal } = useStaged()
		return (
			// SAFETY: a story: the button reads only the collections and confirmations staged above.
			<SyncContext.Provider value={sync as never}>
				<SyncInternalContext.Provider value={internal as never}>
					<Frame>
						<SendCommentsSplitButton
							disabled={disabled}
							isNarrow={isNarrow}
							hidden={false}
							editorText=""
							onSubmit={noop}
							onClearEditor={noop}
						/>
					</Frame>
				</SyncInternalContext.Provider>
			</SyncContext.Provider>
		)
	},
})

const withPort = ({ isNarrow, disabled }: Variant): Story => ({
	render: function Render() {
		const { sync, internal } = useStaged()
		// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
		useAuth()
		// SAFETY: a story: the port reads only the collections and confirmations staged above.
		stageBridge(SyncBridge, sync as never)
		// SAFETY: as above.
		stageBridge(SyncInternalBridge, internal as never)
		return (
			<Frame>
				<Island
					component={SendCommentsSplitButtonPort}
					props={{ disabled, isNarrow, hidden: false, editorText: '' }}
					onEmit={noop}
				/>
			</Frame>
		)
	},
})

export const ReactWide = withReact({ isNarrow: false, disabled: false })
export const PortWide = withPort({ isNarrow: false, disabled: false })

export const ReactNarrow = withReact({ isNarrow: true, disabled: false })
export const PortNarrow = withPort({ isNarrow: true, disabled: false })

export const ReactDisabled = withReact({ isNarrow: false, disabled: true })
export const PortDisabled = withPort({ isNarrow: false, disabled: true })
