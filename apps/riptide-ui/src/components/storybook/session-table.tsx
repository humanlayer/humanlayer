import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { FC } from 'react'

import type { TableSession } from '@/components/session-table/types'
import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'

import { SessionTableWrapper as SessionTableWrapperUi } from './session-table.ui'

const HOTKEY_SCOPE = 'session-table-demo'

export interface SessionTableWrapperProps {
	initialSessions?: TableSession[]
	isArchivedView?: boolean
	isDraftsView?: boolean
}

// The demo's hotkeys read the scopes of this provider, not the preview's: publish them for the Island.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

export const SessionTableWrapper: FC<SessionTableWrapperProps> = ({
	initialSessions,
	isArchivedView = false,
	isDraftsView = false,
}) => (
	<>
		<PublishScopes />
		<Island
			component={SessionTableWrapperUi}
			props={{ initialSessions, isArchivedView, isDraftsView }}
			islandKey="session-table-demo"
		/>
	</>
)

// Wrap with HotkeysProvider for Storybook
export const SessionTableDemo: FC<SessionTableWrapperProps> = (props) => {
	return (
		<HotkeysProvider initiallyActiveScopes={[HOTKEY_SCOPE]}>
			<SessionTableWrapper {...props} />
		</HotkeysProvider>
	)
}
