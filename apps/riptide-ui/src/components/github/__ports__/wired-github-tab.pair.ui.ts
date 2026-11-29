import { Html } from '@effect/ui/html'
import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import { Tabs, TabsRoot } from '@humanlayer/ui/components/tabs.ui'
import { Schema } from 'effect'

import { WiredGitHubTab } from '../WiredGitHubTab.ui'

export const TAB_SCOPE: PullRequestScope = { sessionId: '0198c5f0-0000-7000-8000-000000000001' }

export const TabState = Schema.Literals(['active', 'inactive'])

// The tab body in the owner's tabs, as the session sidebar draws it: its entry is kept mounted, as React's `forceMount` was.
export const WiredGitHubTabDemo = Html.component({
	name: 'WiredGitHubTabDemo',
	props: Schema.Struct({ state: TabState }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Tabs(h, {
			props: {
				value: h.props.state === 'active' ? 'github' : 'other',
				tabs: [{ value: 'github', keepMounted: true }, { value: 'other' }],
			},
			onEmit: { Selected: () => undefined },
			view: (tabs) =>
				TabsRoot(h, tabs, { class: 'min-h-0 flex-1 gap-0' }).children(
					WiredGitHubTab(h, tabs, {
						props: { scope: TAB_SCOPE, workspaceRevision: 'rev-1', deliverySessionId: null },
					}),
				),
		}),
})
