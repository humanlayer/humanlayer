import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Queue, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

import type { RepositoryDraft } from './RepositorySetupForm'
import { repositoryRecipe } from './RepositorySetupForm'
import { RepositorySetupForm } from './RepositorySetupForm.ui'

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]
type ProjectRepository = Project['repositories'][number]

export const RepositorySetupDialogProps = Schema.Struct({
	project: opaque<Project>(),
	identity: Schema.String,
	// Awaited after the save: its rejection only shows a warning.
	onSaved: opaque<() => Promise<void>>(),
})

// `onClose`.
export const RepositorySetupDialogEvents = UiSchema.TaggedEnum({
	RequestedClose: {},
})

const RepositorySetupDialogMessage = UiSchema.TaggedEnum({
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedFormBusy: { busy: Schema.Boolean },
	RequestedCloseDialog: {},
	RequestedCancelForm: {},
	SavedRepository: {},
})

// What `handleSave` tells the dialog once the recipe is saved: the form's save is a Promise, so the close that followed it in
// React's closure arrives as a message. The listener belongs to a running dialog; there is no state here.
const savedListeners = new Set<(identity: string) => void>()

const savedStream = (identity: string) =>
	Stream.callback<typeof RepositorySetupDialogMessage.Type>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const listener = (saved: string) => {
					if (saved === identity) {
						Queue.offerUnsafe(queue, RepositorySetupDialogMessage.SavedRepository())
					}
				}
				savedListeners.add(listener)
				return listener
			}),
			(listener) =>
				Effect.sync(() => {
					savedListeners.delete(listener)
				}),
		),
	)

// `handleSave` of the React dialog: only the changed fields are sent, against the repository as the form mounted with.
const saveRepository =
	(input: {
		readonly project: Project
		readonly identity: string
		readonly initialRepo: ProjectRepository
		readonly canEdit: boolean
		readonly onSaved: () => Promise<void>
	}) =>
	async (draft: RepositoryDraft) => {
		const { project, identity, initialRepo } = input
		if (!input.canEdit) {
			throw new Error('Only the owner can edit this project')
		}

		const edited = repositoryRecipe(draft)
		const changes: Partial<ProjectRepository> = {}
		if (draft.remoteUrl !== initialRepo.remoteUrl) {
			changes.remoteUrl = edited.remoteUrl
		}
		if (draft.defaultBranch !== initialRepo.defaultBranch) {
			changes.defaultBranch = edited.defaultBranch
		}
		if (draft.default !== initialRepo.default) {
			changes.default = edited.default
		}
		if (draft.autoPushBranch !== initialRepo.autoPushBranch) {
			changes.autoPushBranch = edited.autoPushBranch
		}
		if (draft.copyGlobsText !== initialRepo.copyGlobs.join('\n')) {
			changes.copyGlobs = edited.copyGlobs
		}
		if (draft.setupCommand !== (initialRepo.setupCommand ?? '')) {
			changes.setupCommand = edited.setupCommand
		}

		const repositories = project.repositories.map((entry) => {
			if (entry.repositoryIdentity === identity) {
				return { ...entry, ...changes }
			}
			if (changes.default) {
				return { ...entry, default: false }
			}
			return entry
		})

		await Effect.runPromise(
			mutate(readApi().queryClient.projects.v2.update.mutationOptions(), { projectId: project.id, repositories }),
		)
		try {
			await input.onSaved()
		} catch {
			toast.warning('Repository saved, but the project list could not refresh')
		}
		savedListeners.forEach((listener) => listener(identity))
	}

const findRepository = (project: Project, identity: string) =>
	project.repositories.find((entry) => entry.repositoryIdentity === identity)

// Draw it as `RepositorySetupDialog(h, { props: { project, identity, onSaved }, onEmit: { RequestedClose: () => msg } })`.
// It is always open: render it only while it should show, as the React caller did (give it `key: identity`).
// The dialog has no trigger, so the React file stays: the kit returns focus to the opener on close where Radix left it on the body.
export const RepositorySetupDialog = Html.component({
	name: 'RepositorySetupDialog',
	props: RepositorySetupDialogProps,
	model: Schema.Struct({
		// Matches the form's mount-time baseline, not later project refreshes.
		initialRepo: Schema.NullOr(opaque<ProjectRepository>()),
		busy: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
	}),
	message: RepositorySetupDialogMessage,
	events: RepositorySetupDialogEvents,
	restore: false,
}).make({
	init: ($) => ({
		initialRepo: findRepository($.props.project, $.props.identity) ?? null,
		busy: false,
		userId: readBridge(AuthBridge).user?.id ?? null,
	}),
	update: {
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedFormBusy: ($, { busy }) => $.evolve({ busy }),
		// `handleOpenChange(false)`: not while a save is running.
		RequestedCloseDialog: ($) => ($.model.busy ? $.model : $.emit(RepositorySetupDialogEvents.RequestedClose())),
		RequestedCancelForm: ($) => $.emit(RepositorySetupDialogEvents.RequestedClose()),
		SavedRepository: ($) => $.emit(RepositorySetupDialogEvents.RequestedClose()),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => RepositorySetupDialogMessage.ChangedUser({ userId: auth.user?.id ?? null })),
			),
		),
		Subscription.make('saved', [props.identity], ([identity]) => savedStream(identity)),
		// React returned null before it rendered the boundary, so the scope was not held then.
		model.initialRepo !== null &&
			findRepository(props.project, props.identity) !== undefined &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.PROJECT_EDIT_DIALOG,
					rootScopeDisabled: true,
					componentName: 'RepositorySetupDialog',
				}),
			),
	],
	view: (h, model) => {
		const { project, identity, onSaved } = h.props
		const { initialRepo, busy } = model
		if (findRepository(project, identity) === undefined || initialRepo === null) {
			return h.text('')
		}
		const canEdit = (model.userId ?? undefined) === project.resourceOwnerUserId

		const initialDraft: RepositoryDraft = {
			...initialRepo,
			path: null,
			remotes: [],
			copyGlobsText: initialRepo.copyGlobs.join('\n'),
			setupCommand: initialRepo.setupCommand ?? '',
		}

		return Dialog(h, {
			props: { open: true, finalFocus: false },
			onEmit: {
				RequestedOpen: () => undefined,
				// Radix's `onPointerDownOutside` was prevented: a press outside does not close the dialog.
				RequestedClose: ({ reason }) =>
					reason === 'outside-press' ? undefined : RepositorySetupDialogMessage.RequestedCloseDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl',
					showCloseButton: !busy,
					children: [
						DialogHeader(h, { class: 'shrink-0 border-b p-6 pr-12' }).children(
							DialogTitle(h, dialog).children('Repository setup'),
							DialogDescription(h, dialog, { class: 'break-all' }).children(
								identity,
								' · Shared project recipe',
							),
						),
						RepositorySetupForm(h, {
							props: {
								initial: initialDraft,
								onSave: saveRepository({ project, identity, initialRepo, canEdit, onSaved }),
								hasBack: false,
								hotkeyScope: HOTKEY_SCOPES.PROJECT_EDIT_DIALOG,
								disabled: !canEdit,
							},
							onEmit: {
								RequestedCancel: () => RepositorySetupDialogMessage.RequestedCancelForm(),
								RequestedBack: () => undefined,
								ChangedBusy: ({ busy: formBusy }) =>
									RepositorySetupDialogMessage.ChangedFormBusy({ busy: formBusy }),
							},
						}),
					],
				}) ?? h.text(''),
		})
	},
})
