import { Component } from '@effect/ui'
import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import {
	ArchiveProject,
	FinishRemoveRepository,
	NotifyNoExecutionHost,
	ProjectRow,
	ProjectRowEvents,
	ProjectRowMessage,
	ProjectSettingsPage,
	ProjectSettingsPageMessage,
	RefreshAfterArchive,
	UpdateProjectRepositories,
} from './ProjectSettingsPage.ui'

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]

const repository = (identity: string, isDefault: boolean): Project['repositories'][number] => ({
	remoteUrl: `git@github.com:${identity}.git`,
	repositoryIdentity: identity,
	defaultBranch: 'main',
	default: isDefault,
	autoPushBranch: false,
	copyGlobs: [],
})

const project: Project = {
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
	repositories: [repository('github.com/acme/web', true), repository('github.com/acme/docs', false)],
}

const rowProps = { project, expanded: true, userId: 'user-1', host: null }

it('project row: removing the default repository promotes the first remaining one', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ProjectRow, rowProps)
			s.send(ProjectRowMessage.ClickedRemoveRepository({ identity: 'github.com/acme/web' })).expectExact(
				UpdateProjectRepositories,
			)
			expect(s.model.updating).toBe(true)
			expect(s.pending[0]?.command.args.repositories).toEqual([
				{ ...repository('github.com/acme/docs', false), default: true },
			])
			s.resolve(
				UpdateProjectRepositories,
				ProjectRowMessage.SucceededUpdateRepositories({ identities: ['github.com/acme/docs'] }),
			).expectExact(FinishRemoveRepository)
			expect(s.model.updating).toBe(false)
			s.resolve(FinishRemoveRepository, Component.noop)
		}).pipe(Effect.scoped),
	))

it('project row: only the owner removes, and never the last repository', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const stranger = yield* Story.make(ProjectRow, { ...rowProps, userId: 'user-2' })
			stranger.send(ProjectRowMessage.ClickedRemoveRepository({ identity: 'github.com/acme/web' }))
			expect(stranger.model.updating).toBe(false)
			expect(stranger.pending.length).toBe(0)
			const single = yield* Story.make(ProjectRow, {
				...rowProps,
				project: { ...project, repositories: [repository('github.com/acme/web', true)] },
			})
			single.send(ProjectRowMessage.ClickedRemoveRepository({ identity: 'github.com/acme/web' }))
			expect(single.model.updating).toBe(false)
			expect(single.pending.length).toBe(0)
		}).pipe(Effect.scoped),
	))

it('project row: the sources button needs an online host', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ProjectRow, rowProps)
			s.send(ProjectRowMessage.ClickedOpenSources()).expectExact(NotifyNoExecutionHost)
			expect(s.model.sourceHostId).toBeNull()
			s.resolve(NotifyNoExecutionHost, Component.noop)
		}).pipe(Effect.scoped),
	))

it('project row: toggling and archiving are requests to the page', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ProjectRow, rowProps)
			s.send(ProjectRowMessage.ClickedToggle()).emitted(ProjectRowEvents.RequestedToggle())
			s.send(ProjectRowMessage.ClickedArchive()).emitted(ProjectRowEvents.RequestedArchive())
		}).pipe(Effect.scoped),
	))

it('settings page: archiving asks first, then archives, then refreshes the list', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ProjectSettingsPage, {})
			s.send(ProjectSettingsPageMessage.RequestedArchiveProjectRow({ project }))
			expect(s.model.archiveTarget?.id).toBe('project-1')
			s.send(ProjectSettingsPageMessage.ConfirmedArchive()).expectExact(ArchiveProject)
			expect(s.model.archiving).toBe(true)
			s.resolve(ArchiveProject, ProjectSettingsPageMessage.SucceededArchiveProject()).expectExact(
				RefreshAfterArchive,
			)
			expect(s.model.archiving).toBe(false)
			expect(s.model.archiveTarget).not.toBeNull()
			s.resolve(RefreshAfterArchive, ProjectSettingsPageMessage.SucceededRefreshAfterArchive())
			expect(s.model.archiveTarget).toBeNull()
		}).pipe(Effect.scoped),
	))

it('settings page: rows start expanded and a toggle collapses and expands them', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ProjectSettingsPage, {})
			s.send(ProjectSettingsPageMessage.RequestedToggleProjectRow({ projectId: 'project-1' }))
			expect(s.model.collapsedProjectIds).toEqual(['project-1'])
			s.send(ProjectSettingsPageMessage.RequestedToggleProjectRow({ projectId: 'project-1' }))
			expect(s.model.collapsedProjectIds).toEqual([])
		}).pipe(Effect.scoped),
	))

const renderRow = (props: typeof rowProps) =>
	Effect.runPromise(HtmlServer.renderToHtml(ProjectRow, props).pipe(Effect.map(({ html }) => html)))

it('project row: an expanded row lists its repositories with the setup summary', async () => {
	const html = await renderRow(rowProps)
	expect(html).toContain('aria-expanded="true"')
	expect(html).toContain('2 repositories')
	expect(html).toContain('aria-label="Edit setup for github.com/acme/web"')
	expect(html).toContain('No files')
	expect(html).toContain('No setup command')
	expect(html).not.toMatch(/ disabled[ =>]/)
})

it('project row: a collapsed row hides the repositories, and a non-owner cannot edit', async () => {
	const html = await renderRow({ ...rowProps, expanded: false, userId: 'user-2' })
	expect(html).toContain('aria-expanded="false"')
	expect(html).not.toContain('Edit setup for')
	expect(html).toMatch(/ disabled[ =>]/)
})
