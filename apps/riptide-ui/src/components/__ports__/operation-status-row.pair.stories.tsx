import type { Meta, StoryObj } from '@storybook/react'

import { OperationStatusRow } from '../OperationStatusRow'
import { ReactOperationStatusRow } from './ReactOperationStatusRow.reference'

const meta = { title: 'Ports/OperationStatusRow', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const Frame = ({ children }: { children: React.ReactNode }) => (
	<div className="w-[520px] space-y-0 divide-y border rounded-md px-4">{children}</div>
)

const command = 'git clone https://github.com/humanlayer/humanlayer.git ~/code/humanlayer'

const Rows = ({ Row }: { Row: typeof OperationStatusRow }) => (
	<Frame>
		<div>
			<Row name="Check host" status="pending" />
		</div>
		<div>
			<Row name="Clone repository" status="running" />
		</div>
		<div>
			<Row name="Create workspace" status="success" />
		</div>
		<div>
			<Row name="Install dependencies" status="skipped" />
		</div>
	</Frame>
)

const ErrorRows = ({ Row }: { Row: typeof OperationStatusRow }) => (
	<Frame>
		<div>
			<Row name="Clone repository" status="error" errorMessage="Could not reach github.com" />
		</div>
		<div>
			<Row
				name="Authenticate"
				status="error"
				errorMessage="Bad credentials"
				resolutionHint={{ text: 'Sign in again at', url: 'https://example.com/login', anchorText: 'example.com/login' }}
				onRetry={noop}
				onSkip={noop}
			/>
		</div>
		<div>
			<Row name="Run setup" status="error" errorMessage="Exit code 1" command={command} onRetry={noop} />
		</div>
		<div>
			<Row name="Fetch tags" status="running" onRetry={noop} />
		</div>
		<div>
			<Row name="Install dependencies" status="skipped" command={command} />
		</div>
	</Frame>
)

export const ReactStatuses: Story = { render: () => <Rows Row={ReactOperationStatusRow} /> }
export const PortStatuses: Story = { render: () => <Rows Row={OperationStatusRow} /> }
export const ReactErrors: Story = { render: () => <ErrorRows Row={ReactOperationStatusRow} /> }
export const PortErrors: Story = { render: () => <ErrorRows Row={OperationStatusRow} /> }
