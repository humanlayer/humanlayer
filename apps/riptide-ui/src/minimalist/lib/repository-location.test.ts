import { describe, expect, it } from 'vitest'

import {
	needsRepositoryLocation,
	repositoryLocation,
	specRepositoryLocation,
	specRepositoryNames,
	type worktreeSpec,
} from '@/minimalist/lib/repository-location'

const single = {
	directory: '~/code/monorepo',
	workspaceBaseDirectory: '~/.humanlayer/workspaces/fix-login',
	repos: [{ localPath: '.', targetPath: '~/.humanlayer/workspaces/fix-login/monorepo', primary: true }],
}
const multi = {
	directory: '/Users/sam/code/api',
	workspaceBaseDirectory: '~/.humanlayer/workspaces/fix-login',
	repos: [
		{ localPath: '.', targetPath: '~/.humanlayer/workspaces/fix-login/api', primary: true },
		{ localPath: '../web', targetPath: '~/.humanlayer/workspaces/fix-login/web', primary: false },
	],
}
type Spec = Parameters<typeof specRepositoryLocation>[0]
const task = (spec: unknown, timing = 'now', workspaceId: string | null = null) =>
	({ workspace_id: workspaceId, worktree_timing: timing, workspace_spec: spec }) as Parameters<typeof worktreeSpec>[0]

describe('needsRepositoryLocation', () => {
	it('asks on a host that has never set up a worktree task', () => {
		expect(needsRepositoryLocation(task(single), new Set(['their-host']), 'my-host')).toBe(true)
		expect(needsRepositoryLocation(task(single), new Set(['my-host']), 'my-host')).toBe(false)
	})

	it('never asks for a project task, an in-place task, or without a host', () => {
		expect(needsRepositoryLocation(task(single, 'now', 'ws-1'), new Set(), 'my-host')).toBe(false)
		expect(needsRepositoryLocation(task(single, 'never'), new Set(), 'my-host')).toBe(false)
		expect(needsRepositoryLocation(task(null), new Set(), 'my-host')).toBe(false)
		expect(needsRepositoryLocation(task(single), new Set(), null)).toBe(false)
	})
})

describe('repositoryLocation', () => {
	it('normalizes absolute and home paths', () => {
		expect(repositoryLocation(' ~/src/monorepo/ ')).toBe('~/src/monorepo')
		expect(repositoryLocation('/srv//code/app')).toBe('/srv/code/app')
		expect(repositoryLocation('c:\\code\\app')).toBe('C:/code/app')
	})

	it('has none for an empty or relative path', () => {
		expect(repositoryLocation('  ')).toBeNull()
		expect(repositoryLocation('src/monorepo')).toBeNull()
		expect(repositoryLocation('/../x')).toBeNull()
	})
})

describe('spec repository helpers', () => {
	it("gives a single repository's checkout and the directory that holds several", () => {
		expect(specRepositoryLocation(single as Spec)).toBe('~/code/monorepo')
		expect(specRepositoryLocation(multi as Spec)).toBe('/Users/sam/code')
	})

	it('names the repositories', () => {
		expect(specRepositoryNames(single as Spec)).toEqual(['monorepo'])
		expect(specRepositoryNames(multi as Spec)).toEqual(['api', 'web'])
	})
})
