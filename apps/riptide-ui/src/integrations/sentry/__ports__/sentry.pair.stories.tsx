import { Button } from '@humanlayer/ui/components/button'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { AlertCircle, RefreshCw } from 'lucide-react'

import { ErrorDetails } from '@/components/ErrorDetails'

import { RouterErrorComponent } from '../RouterErrorComponent'
import { SentryErrorBoundary } from '../SentryErrorBoundary'
import { SentryFallbackPairDemo } from './sentry.pair.ui'

const meta = {
	title: 'Ports/Sentry',
	parameters: { layout: 'fullscreen' },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

function Boom(): never {
	throw new Error('Boom: cannot read properties of undefined')
}

type Variant = 'default' | 'session-detail' | 'response-editor' | 'markdown' | 'artifact'

const ReactBoundary = ({ variant }: { variant: Variant }) => (
	<SentryErrorBoundary variant={variant} handleRefresh={noop}>
		<Boom />
	</SentryErrorBoundary>
)

const PortBoundary = ({ variant }: { variant: Variant }) => (
	<Island component={SentryFallbackPairDemo} props={{ variant }} />
)

export const ReactDefault: Story = { render: () => <ReactBoundary variant="default" /> }
export const PortDefault: Story = { render: () => <PortBoundary variant="default" /> }
export const ReactSessionDetail: Story = { render: () => <ReactBoundary variant="session-detail" /> }
export const PortSessionDetail: Story = { render: () => <PortBoundary variant="session-detail" /> }
export const ReactResponseEditor: Story = { render: () => <ReactBoundary variant="response-editor" /> }
export const PortResponseEditor: Story = { render: () => <PortBoundary variant="response-editor" /> }
export const ReactMarkdown: Story = { render: () => <ReactBoundary variant="markdown" /> }
export const PortMarkdown: Story = { render: () => <PortBoundary variant="markdown" /> }
export const ReactArtifact: Story = { render: () => <ReactBoundary variant="artifact" /> }
export const PortArtifact: Story = { render: () => <PortBoundary variant="artifact" /> }

const routerError = new Error('Boom: cannot read properties of undefined')

// The router's error component as the app rendered it before the port.
export const ReactRouterError: Story = {
	render: () => (
		<div className="flex flex-col items-center justify-center min-h-[50vh] p-8 text-center">
			<AlertCircle className="w-16 h-16 text-red-500 mb-4" />
			<h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
			<p className="text-muted-foreground mb-6 max-w-md">
				An unexpected error occurred. The error has been reported and we&apos;ll investigate the issue.
			</p>
			<Button onClick={noop} className="gap-2">
				<RefreshCw className="w-4 h-4" />
				Try Again
			</Button>

			<ErrorDetails error={routerError} componentStack="    at Page (src/Page.tsx:1:1)" />
		</div>
	),
}
export const PortRouterError: Story = {
	render: () => (
		<RouterErrorComponent
			error={routerError}
			info={{ componentStack: '    at Page (src/Page.tsx:1:1)' }}
			reset={noop}
		/>
	),
}
