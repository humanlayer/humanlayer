import matter from 'gray-matter'

// gray-matter runs frontmatter that opens with ---js or ---javascript (any case) as code. Task files
// come from the cloud and skills from repos, so that language throws, as invalid YAML does. Every
// spelling reaches the `javascript` engine. Passing options also keeps gray-matter from caching
// every file it has parsed.
function refuseCode(): never {
	throw new Error('frontmatter written in JavaScript is not read')
}

const NO_CODE = { engines: { javascript: refuseCode, js: refuseCode } }

/** gray-matter, without the engine that runs JavaScript. Throws when the frontmatter can't be read. */
export function parseMatter(content: string): matter.GrayMatterFile<string> {
	return matter(content, NO_CODE)
}
