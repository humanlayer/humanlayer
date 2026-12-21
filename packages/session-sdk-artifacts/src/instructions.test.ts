import { describe, expect, it } from 'vitest'

import { artifactInstructions } from './instructions.ts'
import { artifactsHint } from './sync.ts'

const folder = '/repo/.humanlayer/tasks/fix-login'

describe('artifactInstructions', () => {
	it('mentions mv only for a host that moves artifacts with their files', () => {
		expect(artifactInstructions(folder)).toContain(folder)
		expect(artifactInstructions(folder)).not.toContain('mv')
		expect(artifactInstructions(folder, [], true)).toContain('mv')
	})

	it('lists the missing files up to a limit, and the shared folders', () => {
		const missing = Array.from({ length: 52 }, (_, index) => `shot-${index}.png`)
		const text = artifactInstructions(folder, missing, true, [
			{ name: 'design', source: 'tokens/', isEmpty: false },
		])
		expect(text).toContain('- shot-49.png\n- and 2 more')
		expect(text).toContain(`${folder}/design/ comes from tokens/`)
	})
})

describe('artifactsHint', () => {
	it('is the shared instructions, then the session link once there is one', () => {
		const link = 'https://app.example.com/sessions/1'
		expect(artifactsHint('/repo', 'fix-login')).toBe(artifactInstructions(folder))
		expect(artifactsHint('/repo', 'fix-login', link)).toContain(link)
		expect(artifactsHint('/repo', undefined)).toBeUndefined()
	})
})
