import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { PanelTab } from '@/minimalist/lib/thread-panel'
import type { Step, ToolStep, Turn } from '@/minimalist/lib/transcript'
import { UiProvider } from '@/minimalist/lib/ui-state.ui'

import { Transcript } from '../Transcript.ui'

const tool = (id: string, name: string, input: Record<string, unknown>, extra: Partial<ToolStep> = {}): ToolStep => ({
	kind: 'tool',
	id,
	toolCallId: id,
	name,
	input,
	result: null,
	isError: false,
	approvalStatus: null,
	approvalId: null,
	startedAt: 1_000,
	endedAt: 3_400,
	children: [],
	...extra,
})

const STEPS: Step[] = [
	tool(
		'plan',
		'TodoWrite',
		{
			todos: [
				{ content: 'Read the auth module', status: 'completed', activeForm: 'Reading' },
				{ content: 'Add the token helper', status: 'in_progress', activeForm: 'Adding' },
				{ content: 'Run the tests', status: 'pending', activeForm: 'Running' },
			],
		},
		{ result: 'ok' },
	),
	tool('read', 'Read', { file_path: '/repo/src/auth/index.ts' }, { result: 'import { hash } from "bcrypt"' }),
	tool('bash', 'Bash', { command: 'bun test', description: 'Run the tests' }, { result: 'ok' }),
	tool(
		'edit',
		'Edit',
		{
			file_path: '/repo/src/auth/index.ts',
			old_string: "import { hash } from 'bcrypt'",
			new_string: "import { hash } from 'bcrypt'\nimport { signToken } from './jwt'",
		},
		{ endedAt: 4_100 },
	),
]

export const TRANSCRIPT_TURNS: Turn[] = [
	{ kind: 'user', id: 'u1', text: 'Add token signing to the auth module.', author: 'Ada', at: 1_700_000_000_000 },
	{
		kind: 'agent',
		id: 'a1',
		steps: STEPS,
		answer: 'Added signToken to the auth module.',
		startedAt: 1_700_000_001_000,
		endedAt: 1_700_000_005_000,
	},
	{ kind: 'compaction', id: 'c1', at: 1_700_000_010_000 },
	{ kind: 'user', id: 'u2', text: 'Now run the tests.', author: null, at: 1_700_000_020_000 },
]

const TranscriptDemoMessage = UiSchema.TaggedEnum({
	RequestedForkTurn: { id: Schema.String, text: Schema.String },
	RequestedOpenPanel: { tab: opaque<PanelTab>(), file: Schema.optional(Schema.String) },
})

// `Transcript` as the caller of the port draws it: the blocks spread into the element that holds them.
export const TranscriptDemo = Html.component({
	name: 'TranscriptDemo',
	props: Schema.Struct({ running: Schema.Boolean }),
	model: Schema.Struct({}),
	message: TranscriptDemoMessage,
}).make({
	init: () => ({}),
	update: { RequestedForkTurn: ($) => $.model, RequestedOpenPanel: ($) => $.model },
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () =>
				h.div.class('transcript-demo').children(
					Transcript(h, {
						turns: h.props.running ? TRANSCRIPT_TURNS.slice(0, 1) : TRANSCRIPT_TURNS,
						running: h.props.running,
						reviewable: false,
						multiplayer: true,
						onFork: ({ id, text }) => TranscriptDemoMessage.RequestedForkTurn({ id, text }),
						onOpen: (tab, file) => TranscriptDemoMessage.RequestedOpenPanel({ tab, file }),
					}),
				),
		}),
})
