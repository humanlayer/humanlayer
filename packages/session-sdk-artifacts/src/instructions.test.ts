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

	it('mentions mv and rm only for a host that moves artifacts with their files', () => {
		const sentence =
			"Use mv and rm to reorganize. Comments and links follow a moved file. A move onto another file's name makes the content a new version of that file, and the moved file's comments and links stay behind. Move a file and edit it in separate commands, or it can become a new file without them."
		expect(artifactInstructions(folder)).not.toContain('mv')
		expect(artifactInstructions(folder, [], true)).toContain(`\n${sentence}\n`)
	})

	it('names the files that are not on this host, up to a limit', () => {
		expect(artifactInstructions(folder)).not.toContain("hasn't reached this host")
		expect(artifactInstructions(folder, ['plan.md', 'mocks/a.png'])).toContain('\n- plan.md\n- mocks/a.png\n')

		const many = artifactInstructions(
			folder,
			Array.from({ length: 52 }, (_, index) => `shot-${index}.png`),
		)
		expect(many).toContain('\n- shot-49.png\n- and 2 more\n')
	})

	it('names the folders that other tasks share, and why one has no files', () => {
		expect(artifactInstructions(folder)).not.toContain('Other tasks share')
		const text = artifactInstructions(folder, [], true, [
			{ name: 'design', source: 'tokens/ in the task "Design system"', isEmpty: false },
			{ name: 'shots', source: 'screenshots/ in the task 42', isEmpty: true },
		])
		expect(text).toContain('read-only here')
		expect(text).toContain(`\n- ${folder}/design/ comes from tokens/ in the task "Design system"\n`)
		expect(text).toContain(`\n- ${folder}/shots/ comes from screenshots/ in the task 42. It has no files here: `)
	})

	it('says how to copy a shared file so that the copy can be changed at once', () => {
		const text = artifactInstructions(folder, [], true, [{ name: 'design', source: 'tokens/', isEmpty: false }])
		expect(text).toContain(`cat ${folder}/design/colors.md > ${folder}/colors.md`)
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
