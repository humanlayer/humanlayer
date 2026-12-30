import matter from 'gray-matter'
import { afterEach, describe, expect, test } from 'vitest'

import { readFrontmatter } from '../../../src/lib/daemon-artifact-host'

// gray-matter evaluates frontmatter that opens with ---js or ---javascript. Task files come from the
// cloud, so this only sets a harmless global to show whether anything ran.
const ran = '__hlFrontmatterCodeRan'
const globals = globalThis as Record<string, unknown>
const payload = (fence: string) => `---${fence}\n{ type: (globalThis.${ran} = true, 'plan') }\n---\nbody\n`

afterEach(() => {
	delete globals[ran]
})

describe('readFrontmatter', () => {
	test.each(['js', 'javascript', 'JS', 'JavaScript', ' js '])('does not run frontmatter fenced ---%s', (fence) => {
		expect(readFrontmatter(payload(fence))).toEqual({})
		expect(globals[ran]).toBeUndefined()
	})

	test.each([
		'---\ntype: plan\ntitle: "A: plan"\n---\nbody',
		'---yaml\ntype: plan\n---\n',
		'---\nnested:\n  a: 1\n  list: [x, y]\ndate: 2026-09-27\n---\n',
		'---json\n{ "type": "plan" }\n---\n',
		'no frontmatter',
		'',
	])('parses data frontmatter as gray-matter does: %j', (content) => {
		expect(readFrontmatter(content)).toEqual(matter(content, {}).data)
	})
})
