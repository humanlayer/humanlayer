import type { Meta, StoryObj } from '@storybook/react-vite'

import { SettingsSectionNav } from '../SettingsSectionNav'
import { ReactSettingsSectionNav } from './ReactSettingsSectionNav.reference'

const meta = {
	title: 'Ports/SettingsSectionNav',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			// The settings layout's static shell: the sidebar sits in a full-height, non-shrinking column.
			<div className="flex h-[720px] overflow-hidden">
				<div className="h-full shrink-0">
					<Story />
				</div>
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactNav: Story = { render: () => <ReactSettingsSectionNav /> }
// The adapter: the Island over the port.
export const PortNav: Story = { render: () => <SettingsSectionNav /> }
