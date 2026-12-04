import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const cliDir = path.resolve(import.meta.dirname, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(cliDir, 'package.json'), 'utf8')) as {
	name: string
	bin: Record<string, string>
	files: string[]
	optionalDependencies: Record<string, string>
}

// The published @humanlayer/cli package is only package.json plus the launchers
// named in `bin`. If a launcher is missing from git, npm publishes a package
// with no command and nothing else fails.
describe('@humanlayer/cli npm package', () => {
	for (const [name, target] of Object.entries(pkg.bin)) {
		it(`ships the ${name} launcher at ${target}`, () => {
			expect(pkg.files).toContain(target)
			const file = path.join(cliDir, target)
			expect(fs.existsSync(file), `${target} is missing`).toBe(true)
			expect(fs.statSync(file).mode & 0o111, `${target} is not executable`).not.toBe(0)
			const tracked = execFileSync('git', ['ls-files', '--', target], { cwd: cliDir, encoding: 'utf8' })
			expect(tracked.trim(), `${target} is not tracked by git`).toBe(target)
		})
	}

	// The launcher resolves "<package name>-<platform>", so a build published under another name
	// (a self-hosted scope) must name its platform packages the same way.
	it('names every platform package after the main package', () => {
		const launcher = fs.readFileSync(path.join(cliDir, 'bin/humanlayer'), 'utf8')
		expect(launcher).not.toContain('@humanlayer/cli')
		const platforms = fs.readdirSync(path.join(cliDir, 'npm'))
		expect(Object.keys(pkg.optionalDependencies).sort()).toEqual(platforms.map((p) => `${pkg.name}-${p}`).sort())
		for (const platform of platforms) {
			const platformPkg = JSON.parse(fs.readFileSync(path.join(cliDir, 'npm', platform, 'package.json'), 'utf8'))
			expect(platformPkg.name).toBe(`${pkg.name}-${platform}`)
		}
	})
})
