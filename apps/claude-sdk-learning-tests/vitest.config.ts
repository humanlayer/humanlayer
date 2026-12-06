import { defineConfig } from 'vitest/config'

export default defineConfig({
	test: {
		environment: 'node',
		pool: 'forks',
		projects: [
			{
				extends: true,
				test: {
					name: 'learning',
					include: ['src/test/learning/**/*.test.ts'],
					testTimeout: 180_000,
				},
			},
		],
	},
})
