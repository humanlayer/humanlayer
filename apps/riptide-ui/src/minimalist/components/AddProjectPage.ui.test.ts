import { Component } from '@effect/ui'
import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import {
	AddProjectPage,
	AddProjectPageEvents,
	AddProjectPageMessage,
	CreateProject,
	FocusRepositoryInput,
	GoToProject,
	GoToProjectSettings,
} from './AddProjectPage.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

// The repository field takes focus as the page opens.
const open = Effect.gen(function* () {
	const s = yield* HtmlScene.make(AddProjectPage, {})
	return s.expectMount(FocusRepositoryInput()).mounted(FocusRepositoryInput, Component.noop)
})

const add = HtmlLocator.role('button', { name: /^Add project/ })
const remote = HtmlLocator.placeholder('git@github.com:acme/app.git')

it('keeps the submit disabled until the remote is a Git remote, and says what a bad one should look like', () =>
	run(
		Effect.gen(function* () {
			const s = yield* open
			s.expect(add).toBeDisabled(true)
			s.expect(Locator.text('The Git remote the agent pushes to')).toExist()
			s.type(remote, 'not a remote')
			s.expect(Locator.text('Use a Git remote such as git@github.com:acme/app.git')).toExist()
			s.expect(add).toBeDisabled(true)
			s.type(remote, 'git@github.com:acme/app.git')
			s.expect(add).toBeDisabled(false)
			s.expect(HtmlLocator.placeholder('app')).toExist()
		}),
	))

it('adds the project from the form, then toasts and opens it', () =>
	run(
		Effect.gen(function* () {
			const s = yield* open
			s.type(remote, 'git@github.com:acme/app.git')
			s.submit(Locator.attr('class', 'addproj')).expectExact(CreateProject)
			s.expect(add).toBeDisabled(true)
			s.resolve(CreateProject, AddProjectPageMessage.SucceededCreateProject({ projectId: 'p1', name: 'app' }))
				.emitted(AddProjectPageEvents.RequestedToast({ text: 'Added app' }))
				.expectExact(GoToProject)
			s.resolve(GoToProject, Component.noop)
			s.expect(add).toBeDisabled(false)
		}),
	))

it('submits on the command-enter shortcut and toasts the failure', () =>
	run(
		Effect.gen(function* () {
			const s = yield* open
			s.type(remote, 'git@github.com:acme/app.git')
			s.keydown(remote, 'Enter', { meta: true }).expectExact(CreateProject)
			s.resolve(CreateProject, AddProjectPageMessage.FailedCreateProject()).emitted(
				AddProjectPageEvents.RequestedToast({
					text: 'Could not add the project. Check the remote and try again.',
				}),
			)
			s.expect(add).toBeDisabled(false)
		}),
	))

it('goes back to the project settings on Cancel', () =>
	run(
		Effect.gen(function* () {
			const s = yield* open
			s.click(HtmlLocator.role('button', { name: 'Cancel' })).expectExact(GoToProjectSettings)
			s.resolve(GoToProjectSettings, Component.noop)
		}),
	))
