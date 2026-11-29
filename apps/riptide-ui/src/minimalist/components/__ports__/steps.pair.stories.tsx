import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { type ReactNode, useRef } from 'react'

import { useMountEffect } from '@/hooks/useMountEffect'
import { DiffCard, StepList } from '@/minimalist/components/Steps'
import '@/minimalist/styles.css'

import { STEPS, StepsDemo } from './steps.pair.ui'

const meta = { title: 'Ports/Steps', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// Opens every row, then the rows each one drew, as a reader would by clicking.
const OpenAll = ({ children }: { children: ReactNode }) => {
	const host = useRef<HTMLDivElement>(null)
	useMountEffect(() => {
		const timers = [300, 700, 1100].map((delay) =>
			window.setTimeout(() => {
				for (const button of host.current?.querySelectorAll<HTMLButtonElement>('button.clickable[aria-expanded="false"]') ?? []) {
					button.click()
				}
			}, delay),
		)
		return () => timers.forEach((timer) => window.clearTimeout(timer))
	})
	return (
		<div ref={host} className="minimalist-ui" style={{ width: 720, minHeight: 200, position: 'relative', padding: 16 }}>
			{children}
		</div>
	)
}

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="minimalist-ui" style={{ width: 720, minHeight: 200, position: 'relative', padding: 16 }}>
		{children}
	</div>
)

const diffStep = {
	kind: 'tool' as const,
	id: 'diff',
	toolCallId: 'diff',
	name: 'MultiEdit',
	input: { file_path: 'a.ts', edits: [{ old_string: 'a', new_string: 'b\nc' }] },
	result: null,
	isError: false,
	approvalStatus: null,
	approvalId: null,
	startedAt: 1_000,
	endedAt: 3_400,
	children: [],
}

export const ReactCollapsed: Story = {
	render: () => (
		<Frame>
			<div className="steps">
				<StepList steps={STEPS} />
				<DiffCard step={diffStep} />
			</div>
		</Frame>
	),
}

export const PortCollapsed: Story = {
	render: () => (
		<Frame>
			<Island component={StepsDemo} props={{}} />
		</Frame>
	),
}

export const ReactOpened: Story = {
	render: () => (
		<OpenAll>
			<div className="steps">
				<StepList steps={STEPS} />
				<DiffCard step={diffStep} />
			</div>
		</OpenAll>
	),
}

export const PortOpened: Story = {
	render: () => (
		<OpenAll>
			<Island component={StepsDemo} props={{}} />
		</OpenAll>
	),
}
