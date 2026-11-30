import type { Meta, StoryObj } from '@storybook/react'
import type { ReactNode } from 'react'

import { AskCard } from '@/minimalist/components/AskCard'
import { UiProvider } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import { ReactAskCard } from './ReactAskCard.reference'

const meta = { title: 'Ports/AskCard', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="minimalist-ui" style={{ width: 640, minHeight: 120, position: 'relative', padding: 16 }}>
		<UiProvider>
			<div className="col dock">{children}</div>
		</UiProvider>
	</div>
)

const approval = (toolName: string, toolInput: unknown, suggestions: unknown = null) => ({
	id: 'approval',
	tool_name: toolName,
	tool_input: toolInput,
	tool_use_id: 'tool',
	suggestions,
})

const never = () => undefined

const ALLOW = [
	{ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: [{ toolName: 'Bash', ruleContent: 'bun test:*' }] },
]

const LONG = Array.from({ length: 40 }, (_, line) => `echo line ${line}`).join('\n')

const QUESTIONS = {
	questions: [
		{
			question: 'Which database should the plan target?',
			header: 'Pick one',
			options: [
				{ label: 'Postgres', description: 'The existing cluster' },
				{ label: 'SQLite', description: 'Local only' },
			],
		},
		{ question: 'Anything else?', multiSelect: true, options: [{ label: 'Tests' }, { label: 'Docs' }] },
	],
}

const react = (item: ReturnType<typeof approval>, total = 1): Story => ({
	render: () => (
		<Frame>
			<ReactAskCard approval={item} total={total} onDenyWithFeedback={never} />
		</Frame>
	),
})

const port = (item: ReturnType<typeof approval>, total = 1): Story => ({
	render: () => (
		<Frame>
			<AskCard approval={item} total={total} onDenyWithFeedback={never} />
		</Frame>
	),
})

const BASH = approval('Bash', { command: 'bun test' })
const BASH_ALLOW = approval('Bash', { command: 'bun test src' }, ALLOW)
const BASH_LONG = approval('Bash', { command: LONG })
const EDIT = approval('Edit', { file_path: '/repo/src/auth.ts', old_string: 'a\nb', new_string: 'a\nc\nd' })
const OTHER = approval('WebFetch', { url: 'https://example.com' })
const QUESTION = approval('AskUserQuestion', QUESTIONS)
const PLAN = approval('ExitPlanMode', { plan: '# Plan\n\n- Add the table\n- Write the migration' })

export const ReactBash: Story = react(BASH)
export const PortBash: Story = port(BASH)
export const ReactBashAllow: Story = react(BASH_ALLOW, 3)
export const PortBashAllow: Story = port(BASH_ALLOW, 3)
export const ReactBashLong: Story = react(BASH_LONG)
export const PortBashLong: Story = port(BASH_LONG)
export const ReactEdit: Story = react(EDIT)
export const PortEdit: Story = port(EDIT)
export const ReactOtherTool: Story = react(OTHER)
export const PortOtherTool: Story = port(OTHER)
export const ReactQuestion: Story = react(QUESTION)
export const PortQuestion: Story = port(QUESTION)
export const ReactPlan: Story = react(PLAN)
export const PortPlan: Story = port(PLAN)
