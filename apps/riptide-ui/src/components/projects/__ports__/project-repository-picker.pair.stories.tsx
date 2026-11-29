import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { ProjectRepositoryPicker } from '../ProjectRepositoryPicker'
import {
	PAIR_PICKER_HINT,
	pairPickerProps,
	ProjectRepositoryPickerPairDemo,
	type ProjectRepositoryPickerPairVariant,
} from './project-repository-picker.pair.ui'

const meta = {
	title: 'Ports/ProjectRepositoryPicker',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] pb-96">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

type Variant = typeof ProjectRepositoryPickerPairVariant.Type

const ReactPicker = ({ variant }: { variant: Variant }) => (
	<div className="min-w-0 space-y-2">
		<ProjectRepositoryPicker {...pairPickerProps(variant)} onSelect={() => {}} />
		<p className="text-xs text-muted-foreground">{PAIR_PICKER_HINT}</p>
	</div>
)

const portOf = (variant: Variant): Story => ({
	render: () => <Island component={ProjectRepositoryPickerPairDemo} props={{ variant }} />,
})

const reactOf = (variant: Variant): Story => ({ render: () => <ReactPicker variant={variant} /> })

export const ReactGithub = reactOf('github')
export const PortGithub = portOf('github')
export const ReactStaged = reactOf('staged')
export const PortStaged = portOf('staged')
export const ReactEmpty = reactOf('empty')
export const PortEmpty = portOf('empty')
export const ReactNotConnected = reactOf('not-connected')
export const PortNotConnected = portOf('not-connected')
export const ReactLoading = reactOf('loading')
export const PortLoading = portOf('loading')
export const ReactError = reactOf('error')
export const PortError = portOf('error')
export const ReactDisabled = reactOf('disabled')
export const PortDisabled = portOf('disabled')
