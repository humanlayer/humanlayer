/**
 * The anchor GitHub gives a heading, so `[x](#a-heading)` written for GitHub works here too: lower case,
 * with everything but letters, numbers, spaces, `-` and `_` dropped and each space turned into `-`.
 */
export function headingSlug(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
		.replace(/ /g, '-')
}

/**
 * The heading under `root` that the anchor `href` (`#heading-two`) names, or undefined when none does.
 * Repeated headings are `notes`, `notes-1`, `notes-2` in page order, as on GitHub. A heading inside an
 * element that matches `exclude`, like a block shown as removed, is not part of the document, so it
 * neither matches nor counts as a repeat.
 */
export function findAnchoredHeading(
	root: ParentNode,
	href: string,
	{ exclude }: { exclude?: string } = {},
): HTMLElement | undefined {
	let target: string
	try {
		target = decodeURIComponent(href.replace(/^#/, ''))
	} catch {
		return undefined
	}
	const seen = new Map<string, number>()
	for (const heading of root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')) {
		if (exclude && heading.closest(exclude)) continue
		const base = headingSlug(heading.textContent ?? '')
		let slug = base
		while (seen.has(slug)) {
			const count = seen.get(base)! + 1
			seen.set(base, count)
			slug = `${base}-${count}`
		}
		seen.set(slug, 0)
		if (slug === target) return heading
	}
	return undefined
}
