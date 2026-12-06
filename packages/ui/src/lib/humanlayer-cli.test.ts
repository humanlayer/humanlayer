import { afterEach, describe, expect, test, vi } from 'vitest'

import {
	getHumanLayerCliInstallCommand,
	getHumanLayerCliNpxCommand,
	getHumanLayerCliPackageName,
	getHumanLayerCliTarget,
	isHumanLayerCliStage,
} from './humanlayer-cli'

describe('HumanLayer CLI targets', () => {
	test.each([
		['prod', '@humanlayer/cli@latest', null],
		['beta', '@humanlayer/cli@beta', '--beta'],
		['dev', '@humanlayer/cli@dev', '--dev'],
		['local', '@humanlayer/cli@dev', '--local'],
	] as const)('maps %s to its package and environment flag', (stage, packageSpecifier, flag) => {
		expect(getHumanLayerCliTarget(stage)).toEqual({ packageSpecifier, environmentFlag: flag })
	})

	test('builds install and npx commands from the shared package mapping', () => {
		expect(getHumanLayerCliInstallCommand('beta')).toBe('npm install -g @humanlayer/cli@beta')
		expect(getHumanLayerCliNpxCommand('dev', 'agents auth')).toBe('npx @humanlayer/cli@dev agents auth')
	})

	describe('VITE_PUBLIC_HUMANLAYER_CLI_PACKAGE_NAME', () => {
		afterEach(() => {
			vi.unstubAllEnvs()
		})

		test('defaults to @humanlayer/cli', () => {
			expect(getHumanLayerCliPackageName()).toBe('@humanlayer/cli')
		})

		test('uses a self-hosted package name in every command', () => {
			vi.stubEnv('VITE_PUBLIC_HUMANLAYER_CLI_PACKAGE_NAME', '@example/cli')
			expect(getHumanLayerCliTarget('prod')).toEqual({ packageSpecifier: '@example/cli@latest', environmentFlag: null })
			expect(getHumanLayerCliInstallCommand('beta')).toBe('npm install -g @example/cli@beta')
			expect(getHumanLayerCliNpxCommand('dev', 'agents auth')).toBe('npx @example/cli@dev agents auth')
		})
	})

	test('recognizes only supported stages', () => {
		expect(isHumanLayerCliStage('prod')).toBe(true)
		expect(isHumanLayerCliStage('preview')).toBe(false)
		expect(isHumanLayerCliStage(undefined)).toBe(false)
	})
})
