import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Schema } from 'effect'

import { RepositorySetupDialog } from '../RepositorySetupDialog.ui'

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]

export const PAIR_DIALOG_IDENTITY = 'github.com/acme/web'

export const pairDialogProject: Project = {
	id: 'project-1',
	organizationId: 'org-1',
	name: 'Acme',
	description: null,
	private: false,
	createdBy: 'user-1',
	resourceOwnerUserId: 'user-1',
	archived: false,
	createdAt: 0,
	updatedAt: 0,
	repositories: [
		{
			remoteUrl: 'git@github.com:acme/web.git',
			repositoryIdentity: PAIR_DIALOG_IDENTITY,
			defaultBranch: 'main',
			default: true,
			autoPushBranch: true,
			copyGlobs: ['.env.local', '.env.development'],
			setupCommand: 'bun install',
		},
		{
			remoteUrl: 'git@github.com:acme/docs.git',
			repositoryIdentity: 'github.com/acme/docs',
			defaultBranch: 'main',
			default: false,
			autoPushBranch: false,
			copyGlobs: [],
		},
	],
}

export const pairDialogOnSaved = async () => {}

// What `ProjectSettingsPage` renders: the dialog, open, for one repository of the project.
export const RepositorySetupDialogPairDemo = Html.component({
	name: 'RepositorySetupDialogPairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: (_, message) => message,
	view: (h) =>
		RepositorySetupDialog(h, {
			props: { project: pairDialogProject, identity: PAIR_DIALOG_IDENTITY, onSaved: pairDialogOnSaved },
			onEmit: { RequestedClose: () => undefined },
		}),
})
