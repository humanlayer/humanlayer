const DEFAULT_HUMANLAYER_CLI_PACKAGE_NAME = '@humanlayer/cli'

const HUMANLAYER_CLI_TARGETS = {
	local: {
		distTag: 'dev',
		environmentFlag: '--local',
	},
	dev: {
		distTag: 'dev',
		environmentFlag: '--dev',
	},
	beta: {
		distTag: 'beta',
		environmentFlag: '--beta',
	},
	prod: {
		distTag: 'latest',
		environmentFlag: null,
	},
} as const

export type HumanLayerCliStage = keyof typeof HUMANLAYER_CLI_TARGETS

/**
 * The npm package the HumanLayer CLI is installed from. Self-hosted deployments that publish their
 * own CLI build under another scope set VITE_PUBLIC_HUMANLAYER_CLI_PACKAGE_NAME at build time.
 */
export function getHumanLayerCliPackageName(): string {
	return import.meta.env.VITE_PUBLIC_HUMANLAYER_CLI_PACKAGE_NAME || DEFAULT_HUMANLAYER_CLI_PACKAGE_NAME
}

export function isHumanLayerCliStage(value: unknown): value is HumanLayerCliStage {
	return typeof value === 'string' && Object.hasOwn(HUMANLAYER_CLI_TARGETS, value)
}

export function getHumanLayerCliTarget(stage: HumanLayerCliStage) {
	const { distTag, environmentFlag } = HUMANLAYER_CLI_TARGETS[stage]
	return { packageSpecifier: `${getHumanLayerCliPackageName()}@${distTag}`, environmentFlag }
}

export function getHumanLayerCliInstallCommand(stage: HumanLayerCliStage): string {
	return `npm install -g ${getHumanLayerCliTarget(stage).packageSpecifier}`
}

export function getHumanLayerCliNpxCommand(stage: HumanLayerCliStage, args: string): string {
	return `npx ${getHumanLayerCliTarget(stage).packageSpecifier} ${args}`
}
