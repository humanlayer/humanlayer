import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Dialog, DialogContent } from '@humanlayer/ui/components/dialog.ui'
import { Schema } from 'effect'

import {
	RepositorySourceRecoveryDialog,
	RepositorySourceSetupForm,
	RepositorySourceSetupHeader,
} from '../RepositorySourceSetupDialog.ui'

const DemoMessage = UiSchema.TaggedEnum({ Dismissed: {} })

export const SETUP_REPOSITORIES = [
	{ repositoryIdentity: 'github.com/humanlayer/humanlayer', default: true },
	{ repositoryIdentity: 'github.com/humanlayer/humanlayer-cloud', default: false },
	{ repositoryIdentity: 'github.com/humanlayer/docs', default: false },
]

export const SETUP_SOURCES = {
	'github.com/humanlayer/humanlayer': { kind: 'filesystem' as const, path: '~/code/humanlayer' },
	'github.com/humanlayer/humanlayer-cloud': { kind: 'managed_clone' as const },
	'github.com/humanlayer/docs': { kind: 'unknown' as const },
}

// The recovery dialog, or the setup form in a dialog, as the React stories draw them.
export const RepositorySourceSetupDemo = Html.component({
	name: 'RepositorySourceSetupDemo',
	props: Schema.Struct({
		kind: Schema.Literals(['recovery', 'setup', 'setupPending', 'setupSettings']),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { Dismissed: ($) => $.model },
	view: (h) => {
		const { kind } = h.props
		if (kind === 'recovery') {
			return RepositorySourceRecoveryDialog(h, {
				repository: {
					repositoryIdentity: 'github.com/humanlayer/humanlayer',
					default: true,
					sourcePath: '~/code/humanlayer',
				},
				hostName: 'work-laptop',
				isColocated: false,
				pending: false,
				onCancel: DemoMessage.Dismissed(),
				onSave: () => DemoMessage.Dismissed(),
			})
		}
		return Dialog(h, {
			props: { open: true, finalFocus: false },
			onEmit: { RequestedOpen: () => undefined, RequestedClose: () => undefined },
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl',
					children: [
						RepositorySourceSetupHeader(h, dialog, { hostName: 'work-laptop' }),
						RepositorySourceSetupForm(h, {
							props: {
								repositories: SETUP_REPOSITORIES,
								hostName: 'work-laptop',
								initialSources: SETUP_SOURCES,
								isColocated: false,
								allowUnknown: kind === 'setupSettings',
								pending: kind === 'setupPending',
								submitLabel: kind === 'setupSettings' ? 'Save' : 'Save & launch',
							},
							onEmit: { Cancelled: () => undefined, RequestedSave: () => undefined },
						}),
					],
				}) ?? h.text(''),
		})
	},
})
