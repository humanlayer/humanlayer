import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { userEvent } from '@storybook/test'
import { useState } from 'react'

import { DirectorySearchInputWithFilesystem } from '../DirectorySearchInputWithFilesystem'
import { DirectorySearchDemo } from './directory-search-input-with-filesystem.pair.ui'

const meta = { title: 'Ports/DirectorySearchInputWithFilesystem', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const RECENT = ['/Users/demo/code/humanlayer', '/Users/demo/code/humanlayer-cloud', '/Users/demo/work/notes']

const Frame = ({ children }: { children: React.ReactNode }) => <div className="h-72 w-96 p-4">{children}</div>

function ReactField({
	initialValue,
	recentDirectories,
	disabled,
}: {
	initialValue: string
	recentDirectories: string[]
	disabled: boolean
}) {
	const [value, setValue] = useState(initialValue)
	return (
		<Frame>
			<DirectorySearchInputWithFilesystem
				aria-label="Directory"
				value={value}
				onChange={setValue}
				recentDirectories={recentDirectories}
				disabled={disabled}
			/>
		</Frame>
	)
}

const PortField = (props: { initialValue: string; recentDirectories: string[]; disabled: boolean }) => (
	<Frame>
		<Island component={DirectorySearchDemo} props={props} />
	</Frame>
)

const empty = { initialValue: '', recentDirectories: [], disabled: false }
const filled = { initialValue: '/Users/demo/code/humanlayer', recentDirectories: RECENT, disabled: false }
const disabled = { initialValue: '/Users/demo/code/humanlayer', recentDirectories: RECENT, disabled: true }

const findInput = async (canvasElement: HTMLElement) => {
	for (let attempt = 0; attempt < 100; attempt += 1) {
		const input = canvasElement.querySelector('input')
		if (input !== null) {
			return input
		}
		await new Promise((resolve) => setTimeout(resolve, 20))
	}
	return null
}

// Types into the field: the dropdown lists the recent directories that match.
const typeIntoField = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
	const input = await findInput(canvasElement)
	if (input !== null) {
		await userEvent.clear(input)
		await userEvent.type(input, 'hum', { delay: 150 })
		await new Promise((resolve) => setTimeout(resolve, 300))
	}
}

// ArrowDown on a focused, empty field opens the dropdown with the recent directories, and moves the highlight.
const arrowDownInField = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
	const input = await findInput(canvasElement)
	if (input !== null) {
		await userEvent.click(input)
		await userEvent.keyboard('{ArrowDown}')
		// The port's popup takes focus as it opens and gives it back two frames later.
		await new Promise((resolve) => setTimeout(resolve, 200))
		await userEvent.keyboard('{ArrowDown}')
		await new Promise((resolve) => setTimeout(resolve, 300))
	}
}

export const ReactEmpty: Story = { render: () => <ReactField {...empty} /> }
export const PortEmpty: Story = { render: () => <PortField {...empty} /> }
export const ReactFilled: Story = { render: () => <ReactField {...filled} /> }
export const PortFilled: Story = { render: () => <PortField {...filled} /> }
export const ReactDisabled: Story = { render: () => <ReactField {...disabled} /> }
export const PortDisabled: Story = { render: () => <PortField {...disabled} /> }
export const ReactTyped: Story = { ...ReactEmpty, render: () => <ReactField {...empty} recentDirectories={RECENT} />, play: typeIntoField }
export const PortTyped: Story = { ...PortEmpty, render: () => <PortField {...empty} recentDirectories={RECENT} />, play: typeIntoField }
export const ReactArrowDown: Story = { render: () => <ReactField {...empty} recentDirectories={RECENT} />, play: arrowDownInField }
export const PortArrowDown: Story = { render: () => <PortField {...empty} recentDirectories={RECENT} />, play: arrowDownInField }
