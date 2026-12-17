import { describe, expect, it } from 'vitest'

import { artifactInstructions } from './instructions.ts'
import { artifactsHint } from './sync.ts'

const folder = '/repo/.humanlayer/tasks/fix-login'

describe('artifactInstructions', () => {
	it('names every folder', () => {
		const text = artifactInstructions(folder)
		for (const name of ['mocks', 'screenshots', 'experiments', 'evidence', 'uploads', 'tmp'])
			expect(text).toMatch(new RegExp(`^  ${name}/ +\\S`, 'm'))
	})

	it('uses the given path for the task, the search and both previews', () => {
		const text = artifactInstructions(folder)
		expect(text).toContain(`Your task's artifacts are in ${folder}.`)
		expect(text).toContain(`rg "text" ${folder}\n`)
		expect(text).toContain(`\`\`\`task-artifact\n${folder}/mocks/page.html\n\`\`\``)
		expect(text).toContain(`![alt](${folder}/screenshots/image.png)`)
	})
})

describe('artifactsHint', () => {
	const link = 'https://app.example.com/sessions/1'

	it('is the shared instructions, then the session link once there is one', () => {
		expect(artifactsHint('/repo', 'fix-login')).toBe(artifactInstructions(folder))
		const hint = artifactsHint('/repo', 'fix-login', link)
		expect(hint?.startsWith(`${artifactInstructions(folder)}\n\n`)).toBe(true)
		expect(hint).toContain(link)
	})

	it('leaves out what the session lacks', () => {
		expect(artifactsHint('/repo', undefined)).toBeUndefined()
		expect(artifactsHint('/repo', undefined, link)?.startsWith('The user can follow this session')).toBe(true)
	})
})
