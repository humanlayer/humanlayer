import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { LauncherIdentityWired } from '../identity/LauncherIdentityWired'
import { LauncherIdentityWired as LauncherIdentityWiredPort } from '../identity/LauncherIdentityWired.ui'

const meta = {
	title: 'Ports/LauncherWiredIdentity',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[560px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const FILLED = { title: 'Fix session launch stalls', slug: 'fix-session-launch-stalls-ab12cd' }
const EMPTY = { title: '', slug: '' }

function ReactIdentity({ title, slug, disabled }: { title: string; slug: string; disabled?: boolean }) {
	// SAFETY: a story: only the four fields this control reads are given.
	const form = useForm({ defaultValues: { title, slug, prompt: null, ticket: null } as never })
	return <LauncherIdentityWired control={form.control as never} disabled={disabled} />
}

// The React control writes the form on an edit; the port's parent does the same.
function PortIdentity({ title: initialTitle, slug: initialSlug, disabled }: { title: string; slug: string; disabled?: boolean }) {
	const [title, setTitle] = useState(initialTitle)
	const [slug, setSlug] = useState(initialSlug)
	return (
		<Island
			component={LauncherIdentityWiredPort}
			props={{ title, slug, prompt: null, ticket: null, disabled }}
			onEmit={(event) => {
				if (event._tag === 'UpdatedTitle') setTitle(event.value)
				if (event._tag === 'UpdatedSlug') setSlug(event.value)
			}}
		/>
	)
}

export const ReactFilled: Story = { render: () => <ReactIdentity {...FILLED} /> }
export const PortFilled: Story = { render: () => <PortIdentity {...FILLED} /> }
export const ReactEmpty: Story = { render: () => <ReactIdentity {...EMPTY} /> }
export const PortEmpty: Story = { render: () => <PortIdentity {...EMPTY} /> }
export const ReactDisabled: Story = { render: () => <ReactIdentity {...FILLED} disabled /> }
export const PortDisabled: Story = { render: () => <PortIdentity {...FILLED} disabled /> }
