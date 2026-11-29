import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { Step, ToolStep } from '@/minimalist/lib/transcript'

import { DiffCard, StepList, toggledStep } from '../Steps.ui'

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

// No commentary or skill steps: their markdown needs the app's sync and query providers.
export const STEPS: Step[] = [
	{ kind: 'thinking', id: 'think', text: 'Look at the auth module first.\nThen decide where the tokens go.' },
	tool('read', 'Read', { file_path: '/repo/src/auth/index.ts' }, { result: 'import { hash } from "bcrypt"' }),
	tool('grep', 'Grep', { pattern: 'session', path: '/repo/src' }, { result: 'Found matches in 2 files' }),
	tool(
		'bash',
		'Bash',
		{ command: 'npm install jsonwebtoken', description: 'Install JWT dependencies' },
		{ result: 'added 2 packages in 1.2s' },
	),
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
	tool(
		'agent',
		'Task',
		{ description: 'Check the tests', subagent_type: 'implementer' },
		{
			endedAt: null,
			children: [
				tool('child-bash', 'Bash', { command: 'bun test' }, { result: 'Exit code 1: failing', isError: true }),
			],
		},
	),
	tool(
		'fetch',
		'WebFetch',
		{ url: 'https://example.com' },
		{ result: 'ok', approvalStatus: 'pending', endedAt: null },
	),
	tool(
		'denied',
		'Bash',
		{ command: 'rm -rf build' },
		{ result: 'The user denied this tool call with feedback: Do not delete the build', approvalStatus: 'denied' },
	),
]

const StepsDemoMessage = UiSchema.TaggedEnum({
	ToggledStep: { key: Schema.String },
	RequestedToastSteps: { text: Schema.String },
})

// `StepList` and `DiffCard` of Steps.tsx, drawn through the ports, with the open set the owner keeps.
export const StepsDemo = Html.component({
	name: 'StepsDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({ open: Schema.Array(Schema.String), toast: Schema.NullOr(Schema.String) }),
	message: StepsDemoMessage,
}).make({
	init: () => ({ open: [], toast: null }),
	update: {
		ToggledStep: ($, { key }) => $.evolve({ open: [...toggledStep(new Set($.model.open), key)] }),
		RequestedToastSteps: ($, { text }) => $.evolve({ toast: text }),
	},
	view: (h, model) =>
		h.div.class('steps').children(
			StepList(h, {
				steps: STEPS,
				open: new Set(model.open),
				onToggle: (key) => StepsDemoMessage.ToggledStep({ key }),
				onToast: (text) => StepsDemoMessage.RequestedToastSteps({ text }),
			}),
			DiffCard(h, {
				step: tool('diff', 'MultiEdit', {
					file_path: 'a.ts',
					edits: [{ old_string: 'a', new_string: 'b\nc' }],
				}),
			}),
		),
})
