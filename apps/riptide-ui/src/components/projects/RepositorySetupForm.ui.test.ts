import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import {
	RepositorySetupForm,
	RepositorySetupFormEvents,
	RepositorySetupFormMessage,
	SaveRepository,
} from './RepositorySetupForm.ui'

const initial = {
	path: null,
	remoteUrl: 'git@github.com:acme/web.git',
	remotes: [],
	defaultBranch: 'main',
	default: false,
	copyGlobsText: '.env',
	setupCommand: '',
	autoPushBranch: false,
}

const props = {
	initial,
	onSave: async () => {},
	hasBack: false,
	hotkeyScope: 'projects.editDialog',
}

it('repository setup form: a blank default branch is refused until it is edited', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(RepositorySetupForm, props)
			s.send(RepositorySetupFormMessage.ChangedDefaultBranch({ value: '  ' }))
			s.send(RepositorySetupFormMessage.SubmittedForm())
			expect(s.model.defaultBranchError).toBe('Default branch is required')
			expect(s.model.busy).toBe(false)
			s.send(RepositorySetupFormMessage.ChangedDefaultBranch({ value: 'develop' }))
			expect(s.model.defaultBranchError).toBeNull()
		}).pipe(Effect.scoped),
	))

it('repository setup form: saving reports busy, then settles', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(RepositorySetupForm, props)
			s.send(RepositorySetupFormMessage.RequestedMakeDefault())
			s.send(RepositorySetupFormMessage.SubmittedForm())
				.emitted(RepositorySetupFormEvents.ChangedBusy({ busy: true }))
				.expectExact(SaveRepository)
			expect(s.model.busy).toBe(true)
			expect(s.pending[0]?.command.args.draft).toEqual({ ...initial, default: true })
			s.resolve(SaveRepository, RepositorySetupFormMessage.SucceededSaveRepository())
			s.emitted(RepositorySetupFormEvents.ChangedBusy({ busy: false }))
			expect(s.model.busy).toBe(false)
			expect(s.model.error).toBeNull()
		}).pipe(Effect.scoped),
	))

it('repository setup form: a failed save keeps the edits and says so', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(RepositorySetupForm, props)
			s.send(RepositorySetupFormMessage.ChangedSetupCommand({ value: 'bun install' }))
			s.send(RepositorySetupFormMessage.SubmittedForm())
				.emitted(RepositorySetupFormEvents.ChangedBusy({ busy: true }))
				.expectExact(SaveRepository)
			s.resolve(SaveRepository, RepositorySetupFormMessage.FailedSaveRepository())
			s.emitted(RepositorySetupFormEvents.ChangedBusy({ busy: false }))
			expect(s.model.error).toBe('Failed to save repository. Your edits are retained; please try again.')
			expect(s.model.draft.setupCommand).toBe('bun install')
		}).pipe(Effect.scoped),
	))

it('repository setup form: Mod+Enter listens only while idle and enabled', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const idle = yield* Story.make(RepositorySetupForm, props)
			expect(idle.subscriptions.length).toBe(1)
			const disabled = yield* Story.make(RepositorySetupForm, { ...props, disabled: true })
			expect(disabled.subscriptions).toEqual([])
			idle.send(RepositorySetupFormMessage.SubmittedForm()).emitted(
				RepositorySetupFormEvents.ChangedBusy({ busy: true }),
			)
			expect(idle.subscriptions).toEqual([])
			idle.expectExact(SaveRepository)
			idle.resolve(SaveRepository, RepositorySetupFormMessage.SucceededSaveRepository())
			idle.emitted(RepositorySetupFormEvents.ChangedBusy({ busy: false }))
		}).pipe(Effect.scoped),
	))
