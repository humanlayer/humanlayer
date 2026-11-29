import { Button } from '@humanlayer/ui/components/button'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { BillingTabContentPure } from '../BillingTabContent'
import { SyncSettingsSection } from '../SyncSettingsSection'
import { BillingPureDemo, PAIR_LOADED } from './billing-tab-content.pair.ui'
import { ReactSyncSettingsSection } from './ReactSyncSettingsSection.reference'

const meta = { title: 'Ports/BillingSync', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The sync path is a persisted store: scenes of one story would otherwise leak their pick into the next.
const resetSyncPath = () => useSettingsStore.setState({ syncForceMode: 'auto' })

export const ReactBillingLoading: Story = { render: () => <BillingTabContentPure state="loading" /> }
export const PortBillingLoading: Story = {
	render: () => <Island component={BillingPureDemo} props={{ which: 'loading' }} />,
}

export const ReactBillingError: Story = {
	render: () => <BillingTabContentPure state="error" error="Failed to load billing information." />,
}
export const PortBillingError: Story = {
	render: () => <Island component={BillingPureDemo} props={{ which: 'error' }} />,
}

export const ReactBillingPro: Story = {
	render: () => (
		<BillingTabContentPure
			{...PAIR_LOADED}
			state="loaded"
			tier="pro"
			onPromoCodeChange={noop}
			onApplyPromoCode={noop}
		>
			<Button variant="outline">Manage subscription</Button>
		</BillingTabContentPure>
	),
}
export const PortBillingPro: Story = {
	render: () => <Island component={BillingPureDemo} props={{ which: 'pro' }} />,
}

export const ReactBillingStarter: Story = {
	render: () => (
		<BillingTabContentPure
			{...PAIR_LOADED}
			state="loaded"
			tier="starter"
			onPromoCodeChange={noop}
			onApplyPromoCode={noop}
		>
			<Button variant="outline">Manage subscription</Button>
		</BillingTabContentPure>
	),
}
export const PortBillingStarter: Story = {
	render: () => <Island component={BillingPureDemo} props={{ which: 'starter' }} />,
}

export const ReactSync: Story = {
	render: () => {
		resetSyncPath()
		return <ReactSyncSettingsSection />
	},
}
export const PortSync: Story = {
	render: () => {
		resetSyncPath()
		return <SyncSettingsSection />
	},
}
