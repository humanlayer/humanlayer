import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'

import { type AvailableUpdate, UPDATE_CHECK_QUERY_KEY, UpdateProvider } from '@/hooks/use-update'

import { UpdatesSettingsSection } from '../UpdatesSettingsSection'
import { UpdatesSettingsSectionDemo } from './updates-settings-section.pair.ui'

const meta = {
	title: 'Ports/UpdatesSettingsSection',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] max-w-full">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const CHECKED_AT = Date.UTC(2026, 0, 1, 12, 30, 0)

const UPDATE: AvailableUpdate = {
	version: '0.204.0',
	body: '## What changed\n\n- Faster sidebar\n- **Fixes** the long title\n\n`bun run check` passes.',
	currentVersion: '0.203.0',
	urgency: 'normal',
	rawJson: { version: '0.204.0', notes: 'What changed', pub_date: '2026-01-01T00:00:00Z' },
	changelogUrl: 'https://docs.humanlayer.com/release-notes',
}

// `undefined` is a page nobody checked yet, `null` a check that found nothing.
type Variant = AvailableUpdate | null | undefined

// Seeds the update check's cache before the provider reads it: a check at a fixed time, with the given answer.
function Seed({ variant, children }: { variant: Variant; children: ReactNode }) {
	const queryClient = useQueryClient()
	useState(() => {
		if (variant !== undefined) {
			queryClient.setQueryData(UPDATE_CHECK_QUERY_KEY, variant, { updatedAt: CHECKED_AT })
		}
	})
	return children
}

const react = (variant: Variant): Story => ({
	render: () => (
		<Seed variant={variant}>
			<UpdateProvider>
				<UpdatesSettingsSection />
			</UpdateProvider>
		</Seed>
	),
})
const port = (variant: Variant): Story => ({
	render: () => (
		<Seed variant={variant}>
			<Island component={UpdatesSettingsSectionDemo} props={{}} islandKey="updates-settings-section-story" />
		</Seed>
	),
})

export const ReactUnchecked = react(undefined)
export const PortUnchecked = port(undefined)
export const ReactUpToDate = react(null)
export const PortUpToDate = port(null)
export const ReactUpdateAvailable = react(UPDATE)
export const PortUpdateAvailable = port(UPDATE)
