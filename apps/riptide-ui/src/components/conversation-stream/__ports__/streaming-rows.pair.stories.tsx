import type { Meta, StoryObj } from '@storybook/react-vite'

import type { RiptideStreamDB } from '@/collections/stream'

import { StreamingTextRow } from '../StreamingTextRow'
import { StreamingThinkingRow } from '../StreamingThinkingRow'
import { ReactStreamingTextRow } from './ReactStreamingTextRow.reference'
import { ReactStreamingThinkingRow } from './ReactStreamingThinkingRow.reference'

const meta = {
	title: 'Ports/StreamingRows',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] bg-background p-4 text-foreground">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const EVENT_ID = 'event-1'

// Deltas older than the reveal's cutoff are appended at once, so both sides show the whole text after the first tick.
const OLD = 0

const delta = (content: string, seq: number) => ({
	conversation_event_id: EVENT_ID,
	delta_seq: seq,
	content,
	timestamp: OLD,
})

const collectionOf = (rows: ReadonlyArray<ReturnType<typeof delta>>) => ({
	subscribeChanges: (callback: (changes: ReadonlyArray<{ type: 'insert'; value: (typeof rows)[number] }>) => void) => {
		callback(rows.map((value) => ({ type: 'insert' as const, value })))
		return { unsubscribe: () => {} }
	},
})

const dbOf = (
	text: ReadonlyArray<ReturnType<typeof delta>>,
	thinking: ReadonlyArray<ReturnType<typeof delta>>,
): RiptideStreamDB =>
	// SAFETY: the rows only read `collections.textDeltas` and `collections.thinkingDeltas`, through `subscribeChanges`.
	({ collections: { textDeltas: collectionOf(text), thinkingDeltas: collectionOf(thinking) } }) as never

const TEXT = dbOf(
	[
		delta('Here is the **plan**:\n\n- read the reducers\n- port the rows\n\n', 0),
		delta('```ts\nconst answer = 42\n```\n\nA closing line.', 1),
	],
	[],
)
const THINKING = dbOf([], [delta('Weighing the options before the next step.', 0)])
const EMPTY = dbOf([], [])

const rowProps = { conversationEventId: EVENT_ID, messageSeq: 0, blockSeq: 0 }

export const ReactText: Story = { render: () => <ReactStreamingTextRow {...rowProps} db={TEXT} /> }
export const PortText: Story = { render: () => <StreamingTextRow {...rowProps} db={TEXT} /> }

export const ReactThinking: Story = { render: () => <ReactStreamingThinkingRow {...rowProps} db={THINKING} /> }
export const PortThinking: Story = { render: () => <StreamingThinkingRow {...rowProps} db={THINKING} /> }

// Nothing revealed yet: both draw nothing.
export const ReactNothingYet: Story = { render: () => <ReactStreamingTextRow {...rowProps} db={EMPTY} /> }
export const PortNothingYet: Story = { render: () => <StreamingTextRow {...rowProps} db={EMPTY} /> }
