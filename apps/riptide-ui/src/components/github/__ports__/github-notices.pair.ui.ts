import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DaemonTooOldNotice } from '../DaemonTooOldNotice.ui'
import { FailingCheckCountBadge } from '../FailingCheckCountBadge.ui'
import { GitHubConnectPrompt } from '../GitHubConnectPrompt.ui'
import { GitHubOtherBranchesDivider } from '../GitHubOtherBranchesDivider.ui'
import { GitHubPermissionPrompt } from '../GitHubPermissionPrompt.ui'
import { GitHubRepositoriesWithoutAppNote } from '../GitHubRepositoriesWithoutAppNote.ui'

export const GitHubNoticeVariant = Schema.Literals([
	'daemon-named',
	'daemon-unnamed',
	'connect-not-connected-admin',
	'connect-not-connected-member',
	'connect-disabled-admin',
	'connect-disabled-member',
	'connect-repositories-admin',
	'connect-repositories-plural-member',
	'permission-admin',
	'permission-member',
	'without-app-admin',
	'without-app-member',
	'failing-badge',
	'other-branches',
])

const Message = UiSchema.TaggedEnum({ ClickedAction: {} })

const SETTINGS_URL = 'https://example.com/settings'

export const GitHubNoticesDemo = Html.component({
	name: 'GitHubNoticesDemo',
	props: Schema.Struct({ variant: GitHubNoticeVariant }),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { ClickedAction: ($) => $.model },
	view: (h) => {
		const action = Message.ClickedAction()
		switch (h.props.variant) {
			case 'daemon-named':
				return DaemonTooOldNotice(h, { hostName: 'querytale', onOpenDaemonSettings: action })
			case 'daemon-unnamed':
				return DaemonTooOldNotice(h, { hostName: null, onOpenDaemonSettings: action })
			case 'connect-not-connected-admin':
				return GitHubConnectPrompt(h, {
					reason: 'not_connected',
					isAdmin: true,
					settingsUrl: SETTINGS_URL,
					onOpenExternal: action,
					onAction: action,
				})
			case 'connect-not-connected-member':
				return GitHubConnectPrompt(h, {
					reason: 'not_connected',
					isAdmin: false,
					settingsUrl: SETTINGS_URL,
					onOpenExternal: action,
					onAction: action,
				})
			case 'connect-disabled-admin':
				return GitHubConnectPrompt(h, {
					reason: 'disabled',
					isAdmin: true,
					settingsUrl: SETTINGS_URL,
					onOpenExternal: action,
					onAction: action,
				})
			case 'connect-disabled-member':
				return GitHubConnectPrompt(h, {
					reason: 'disabled',
					isAdmin: false,
					settingsUrl: SETTINGS_URL,
					onOpenExternal: action,
					onAction: action,
				})
			case 'connect-repositories-admin':
				return GitHubConnectPrompt(h, {
					reason: 'repositories_without_app',
					isAdmin: true,
					settingsUrl: SETTINGS_URL,
					repositories: ['humanlayer/humanlayer'],
					onOpenExternal: action,
					onAction: action,
				})
			case 'connect-repositories-plural-member':
				return GitHubConnectPrompt(h, {
					reason: 'repositories_without_app',
					isAdmin: false,
					settingsUrl: SETTINGS_URL,
					repositories: ['humanlayer/humanlayer', 'humanlayer/syncopate'],
					onOpenExternal: action,
					onAction: action,
				})
			case 'permission-admin':
				return GitHubPermissionPrompt(h, { isAdmin: true, settingsUrl: SETTINGS_URL, onOpenExternal: action })
			case 'permission-member':
				return GitHubPermissionPrompt(h, { isAdmin: false, settingsUrl: SETTINGS_URL, onOpenExternal: action })
			case 'without-app-admin':
				return GitHubRepositoriesWithoutAppNote(h, {
					repositories: ['humanlayer/humanlayer', 'humanlayer/syncopate'],
					isAdmin: true,
					onOpenSettings: action,
				})
			case 'without-app-member':
				return GitHubRepositoriesWithoutAppNote(h, {
					repositories: ['humanlayer/humanlayer'],
					isAdmin: false,
					onOpenSettings: action,
				})
			case 'failing-badge':
				return h.div
					.class('flex items-center gap-2 text-xs')
					.children(
						'typecheck',
						FailingCheckCountBadge(h, { count: 3 }),
						FailingCheckCountBadge(h, { count: 0 }),
					)
			case 'other-branches':
				return GitHubOtherBranchesDivider(h, { count: 2 })
		}
	},
})
