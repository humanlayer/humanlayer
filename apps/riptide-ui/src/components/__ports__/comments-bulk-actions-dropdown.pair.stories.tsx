import { CommentsBulkActionsDropdownView } from '@humanlayer/ui/components/comments-bulk-actions-dropdown'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createCollection } from '@tanstack/db'
import { useState } from 'react'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { useSessionInputStore } from '@/hooks/stores/sessionInputStore'

import { CommentsBulkActionsDropdown as PortCommentsBulkActionsDropdown } from '../CommentsBulkActionsDropdown.ui'

const meta = { title: 'Ports/WiredCommentsBulkActionsDropdown', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ARTIFACT_ID = 'artifact-1'

const commentRow = (id: string, text: string, resolved: boolean) => ({
	id,
	artifact_id: ARTIFACT_ID,
	is_deleted: false,
	is_resolved: resolved,
	reply_to_comment_id: null,
	content_text: text,
	created_by_user_id: 'user-1',
	commented_upon_block_text: null,
	previous_block_text: null,
	next_block_text: null,
})

const UNRESOLVED = [commentRow('c1', 'Tighten this section', false), commentRow('c2', 'Which owner?', false)]

function commentsCollection(rows: typeof UNRESOLVED) {
	return createCollection<(typeof UNRESOLVED)[number], string>({
		id: `comments-bulk-${crypto.randomUUID()}`,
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

interface Variant {
	comments: typeof UNRESOLVED
	canAppend: boolean
}

const prepare = (variant: Variant) => {
	useSessionInputStore.setState({ appendToEditor: variant.canAppend ? () => undefined : null })
}

const noop = () => undefined

// What the wired React component draws: the pure view over the model its hook builds.
function ReactDropdown({ variant }: { variant: Variant }) {
	prepare(variant)
	const model = {
		threadCount: variant.comments.length,
		copyForAgent: noop,
		sendToAgent: variant.canAppend ? noop : undefined,
		sendToAgentAndResolve: variant.canAppend ? noop : undefined,
		resolveAll: noop,
	}
	return (
		<div className="flex h-56 items-start pl-[400px] pt-4">
			<CommentsBulkActionsDropdownView model={model} />
		</div>
	)
}

function PortDropdown({ variant }: { variant: Variant }) {
	prepare(variant)
	const [collection] = useState(() => commentsCollection(variant.comments))
	// The preview's publisher stages the sync context again when it renders: this renders after it and stages the story's.
	// SAFETY: a story: the port reads only the artifact comments collection of the sync context.
	stageBridge(SyncBridge, { artifactCommentsCollection: collection } as never)
	return (
		<div className="flex h-56 items-start pl-[400px] pt-4">
			<Island component={PortCommentsBulkActionsDropdown} props={{ artifactId: ARTIFACT_ID }} />
		</div>
	)
}

const EMPTY: Variant = { comments: [], canAppend: false }
const COMMENTS: Variant = { comments: UNRESOLVED, canAppend: false }
const WITH_AGENT_INPUT: Variant = { comments: UNRESOLVED, canAppend: true }

export const ReactEmpty: Story = { render: () => <ReactDropdown variant={EMPTY} /> }
export const PortEmpty: Story = { render: () => <PortDropdown variant={EMPTY} /> }
export const ReactComments: Story = { render: () => <ReactDropdown variant={COMMENTS} /> }
export const PortComments: Story = { render: () => <PortDropdown variant={COMMENTS} /> }
export const ReactWithAgentInput: Story = { render: () => <ReactDropdown variant={WITH_AGENT_INPUT} /> }
export const PortWithAgentInput: Story = { render: () => <PortDropdown variant={WITH_AGENT_INPUT} /> }
