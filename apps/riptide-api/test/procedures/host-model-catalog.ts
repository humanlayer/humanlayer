import type { HostModelCatalog } from '@humanlayer/schemas/zod/model-catalog'
export const catalog: HostModelCatalog = {
	probedAt: Date.now(),
	anthropic: { status: 'ok', models: [] },
	codex: {
		status: 'ok',
		models: [
			{
				provider: 'codex',
				value: 'gpt-7-nova',
				label: 'Nova',
				hidden: false,
				isDefault: true,
				effortLevels: ['medium', 'high', 'max', 'ultra'],
				supportsFastMode: false,
				supportsAutoMode: false,
			},
		],
	},
}
