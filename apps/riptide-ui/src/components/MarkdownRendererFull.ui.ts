import { Command, Component, Mount, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CommandToken } from '@humanlayer/ui/components/command-token.ui'
import { CodeCopyButton, hardenUrl } from '@humanlayer/ui/components/markdown-renderer.ui'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import katex from 'katex'
import type {
	Definition,
	FootnoteDefinition,
	ListItem,
	Nodes,
	PhrasingContent,
	Root,
	RootContent,
	Table,
	TableCell,
} from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import remarkBreaks from 'remark-breaks'

import 'katex/dist/katex.min.css'

import { PierreCodeFence } from '@/components/PierreCodeFence.ui'
import { TaskArtifactMarkdownElement } from '@/components/TaskArtifactInline.ui'
import { TaskArtifactViewer } from '@/components/TaskArtifactViewer.ui'
import { openExternalUrl } from '@/integrations/desktop/external-url'
import {
	remarkTaskArtifactImages,
	remarkTaskArtifactMentions,
	TASK_ARTIFACT_IMAGE_TAG,
	TASK_ARTIFACT_MENTION_TAG,
} from '@/lib/task-artifact-remark'
import { isDesktop } from '@/lib/utils'

// Streamdown, remark-rehype, rehype-raw, rehype-sanitize, rehype-harden and rehype-katex are React or unified packages the app
// does not depend on directly, so the body is parsed to mdast with the app's own `mdast-util-from-markdown` (the parser
// `doc-anchors` uses), the remark plugins the React file ran are applied to that tree, and the DOM that remark-rehype, the
// sanitize and harden plugins and the React file's `components` produced is drawn by the folds below.

// ---------------------------------------------------------------------------
// Math: `$$...$$` (inline) and `$$` fences (display), as `@streamdown/math` parses them
// ---------------------------------------------------------------------------

// Private-use marks: a math span leaves `<open><index><close>` in the text, so the markdown around it parses as it would.
const MATH_OPEN = ''
const MATH_CLOSE = ''
const MATH_MARK = /(\d+)/

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/
const FLOW_MATH_OPEN = /^ {0,3}\$\$[^$]*$/
const FLOW_MATH_CLOSE = /^ {0,3}\$\$\s*$/
// A code span shields its dollars; otherwise `$$...$$` is inline math (`singleDollarTextMath` is off).
const INLINE_MATH = /(`+)[\s\S]*?\1|\$\$([^$]+?)\$\$/g

// A `$$` fence is a `math` code block, as a ```math fence is: both render display math.
const extractMath = (source: string): { readonly text: string; readonly maths: ReadonlyArray<string> } => {
	const maths: Array<string> = []
	const lines = source.split('\n')
	const out: Array<string> = []
	let pending: Array<string> = []
	let fence: { readonly char: string; readonly length: number } | null = null

	const flush = () => {
		if (pending.length > 0) {
			out.push(
				pending.join('\n').replace(INLINE_MATH, (match: string, _ticks: string, math: string | undefined) => {
					if (math === undefined) {
						return match
					}
					maths.push(math)
					return `${MATH_OPEN}${maths.length - 1}${MATH_CLOSE}`
				}),
			)
			pending = []
		}
	}

	for (let index = 0; index < lines.length; index++) {
		const line = lines[index] ?? ''
		const fenceMatch = FENCE_LINE.exec(line)
		if (fence !== null) {
			out.push(line)
			const mark = fenceMatch?.[1]
			if (
				mark !== undefined &&
				mark.startsWith(fence.char) &&
				mark.length >= fence.length &&
				line.trim() === mark
			) {
				fence = null
			}
			continue
		}
		if (fenceMatch?.[1] !== undefined) {
			flush()
			fence = { char: fenceMatch[1].charAt(0), length: fenceMatch[1].length }
			out.push(line)
			continue
		}
		if (FLOW_MATH_OPEN.test(line)) {
			flush()
			const body: Array<string> = []
			let next = index + 1
			while (next < lines.length && !FLOW_MATH_CLOSE.test(lines[next] ?? '')) {
				body.push(lines[next] ?? '')
				next++
			}
			out.push('~~~math', ...body, '~~~')
			index = next
			continue
		}
		pending.push(line)
	}
	flush()
	return { text: out.join('\n'), maths }
}

// ---------------------------------------------------------------------------
// Streaming: the part of remend this port keeps
// ---------------------------------------------------------------------------

const countOccurrences = (text: string, marker: string): number => text.split(marker).length - 1

// `parseIncompleteMarkdown`: close the unfinished span at the end of the text, so streaming does not flash raw markers.
// Only the last block is looked at, and only code spans, `**`, `__` and `~~` (remend also closes links, single emphasis and math).
const closeIncompleteMarkdown = (text: string): string => {
	let fenced = false
	let mark = ''
	for (const line of text.split('\n')) {
		const match = FENCE_LINE.exec(line)
		const found = match?.[1]
		if (found === undefined) {
			continue
		}
		if (!fenced) {
			fenced = true
			mark = found
		} else if (found.startsWith(mark.charAt(0)) && found.length >= mark.length && line.trim() === found) {
			fenced = false
		}
	}
	if (fenced) {
		return text
	}
	const split = text.lastIndexOf('\n\n')
	const start = split === -1 ? 0 : split + 2
	const head = text.slice(0, start)
	const tail = text.slice(start)
	const closers = ['**', '__', '~~'].filter((marker) => countOccurrences(tail, marker) % 2 === 1)
	// remend closes the emphasis markers first and the code span last.
	const code = countOccurrences(tail.replace(/``+/g, ''), '`') % 2 === 1 ? '`' : ''
	return `${head}${tail}${closers.join('')}${code}`
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

interface MarkdownNode {
	type: string
	value?: string
	url?: string
	alt?: string | null
	children?: MarkdownNode[]
	data?: Record<string, unknown>
}

interface ParseOptions {
	readonly content: string
	readonly preserveSingleLineBreaks: boolean
	readonly preserveXmlTags: boolean
	readonly streaming: boolean
	readonly artifactMentions: boolean
}

interface Parsed {
	readonly root: Root
	readonly maths: ReadonlyArray<string>
	readonly definitions: ReadonlyMap<string, Definition>
	readonly footnoteDefinitions: ReadonlyMap<string, FootnoteDefinition>
}

const normalizeIdentifier = (value: string): string =>
	value
		.replace(/[\t\n\r ]+/g, ' ')
		.trim()
		.toLowerCase()

const collectDefinitions = (
	node: Nodes,
	definitions: Map<string, Definition>,
	footnotes: Map<string, FootnoteDefinition>,
): void => {
	if (node.type === 'definition') {
		const key = normalizeIdentifier(node.identifier)
		if (!definitions.has(key)) {
			definitions.set(key, node)
		}
	}
	if (node.type === 'footnoteDefinition') {
		const key = node.identifier.toUpperCase()
		if (!footnotes.has(key)) {
			footnotes.set(key, node)
		}
	}
	if ('children' in node) {
		for (const child of node.children) {
			collectDefinitions(child, definitions, footnotes)
		}
	}
}

export const preserveRawNodeLineBreaks = () => (tree: MarkdownNode) => {
	const visit = (node: MarkdownNode) => {
		if (!node.children) return

		for (let index = 0; index < node.children.length; index += 1) {
			const child = node.children[index]
			if (!child) continue
			if (child.type !== 'html' || !child.value?.includes('\n')) {
				visit(child)
				continue
			}

			const lines = child.value.split('\n')
			const replacement: MarkdownNode[] = []
			for (const [lineIndex, line] of lines.entries()) {
				if (lineIndex > 0) replacement.push({ type: 'break' })
				if (line) replacement.push({ type: 'text', value: line })
			}
			node.children.splice(index, 1, ...replacement)
			index += replacement.length - 1
		}
	}

	visit(tree)
}

// Streamdown's `Go` plugin: without rehype-raw, a raw HTML node is its source as text.
const htmlToText = (tree: MarkdownNode) => {
	for (const [index, child] of (tree.children ?? []).entries()) {
		if (child.type === 'html') {
			;(tree.children ?? [])[index] = { type: 'text', value: child.value ?? '' }
		} else {
			htmlToText(child)
		}
	}
}

const PARSE_CACHE_SIZE = 64

const parseCache = new Map<string, Parsed>()

const parseUncached = (options: ParseOptions): Parsed => {
	const prepared = options.streaming ? closeIncompleteMarkdown(options.content) : options.content
	const { text, maths } = extractMath(prepared)
	const root = fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })
	// SAFETY: MarkdownNode is the structural subset of mdast the remark plugins read and write.
	const tree = root as MarkdownNode
	if (options.preserveSingleLineBreaks) {
		remarkBreaks()(root)
	}
	if (options.preserveXmlTags) {
		preserveRawNodeLineBreaks()(tree)
	}
	remarkTaskArtifactImages()(tree)
	if (options.artifactMentions) {
		remarkTaskArtifactMentions()(tree)
	}
	if (options.preserveXmlTags) {
		htmlToText(tree)
	}
	const definitions = new Map<string, Definition>()
	const footnoteDefinitions = new Map<string, FootnoteDefinition>()
	collectDefinitions(root, definitions, footnoteDefinitions)
	return { root, maths, definitions, footnoteDefinitions }
}

const parseMarkdown = (options: ParseOptions): Parsed => {
	const key = `${options.preserveSingleLineBreaks}:${options.preserveXmlTags}:${options.streaming}:${options.artifactMentions}\0${options.content}`
	const cached = parseCache.get(key)
	if (cached !== undefined) {
		return cached
	}
	const parsed = parseUncached(options)
	if (parseCache.size >= PARSE_CACHE_SIZE) {
		const oldest = parseCache.keys().next().value
		if (oldest !== undefined) {
			parseCache.delete(oldest)
		}
	}
	parseCache.set(key, parsed)
	return parsed
}

// ---------------------------------------------------------------------------
// KaTeX
// ---------------------------------------------------------------------------

const KATEX_ERROR_COLOR = 'var(--color-muted-foreground)'

interface KatexHost {
	readonly class: string
	readonly attrs: ReadonlyArray<readonly [string, string]>
	readonly inner: string
}

const katexCache = new Map<string, KatexHost>()

// rehype-katex: render with errors thrown, fall back to the ignoring render, and last to the source in an error span.
const renderKatexHtml = (latex: string, displayMode: boolean): string => {
	try {
		return katex.renderToString(latex, { displayMode, throwOnError: true, errorColor: KATEX_ERROR_COLOR })
	} catch {
		try {
			return katex.renderToString(latex, {
				displayMode,
				strict: 'ignore',
				throwOnError: false,
				trust: false,
				errorColor: KATEX_ERROR_COLOR,
			})
		} catch (error) {
			const span = document.createElement('span')
			span.className = 'katex-error'
			span.style.color = KATEX_ERROR_COLOR
			span.title = String(error)
			span.textContent = latex
			return span.outerHTML
		}
	}
}

// KaTeX's markup as the root element's class and attributes plus its inner HTML: the host element is drawn by the view and the
// inner HTML goes in by a mount.
const katexHostOf = (latex: string, displayMode: boolean): KatexHost => {
	const key = `${displayMode ? 'display' : 'inline'}\0${latex}`
	const cached = katexCache.get(key)
	if (cached !== undefined) {
		return cached
	}
	const template = document.createElement('template')
	template.innerHTML = renderKatexHtml(latex, displayMode)
	const root = template.content.firstElementChild
	const host: KatexHost =
		root === null
			? { class: '', attrs: [], inner: '' }
			: {
					class: root.className,
					attrs: root
						.getAttributeNames()
						.filter((name) => name !== 'class')
						.map((name) => [name, root.getAttribute(name) ?? ''] as const),
					inner: root.innerHTML,
				}
	if (katexCache.size >= 256) {
		const oldest = katexCache.keys().next().value
		if (oldest !== undefined) {
			katexCache.delete(oldest)
		}
	}
	katexCache.set(key, host)
	return host
}

const SetKatexHtml = Mount.make(
	'SetKatexHtml',
	{ args: { html: Schema.String } },
	(node: HTMLElement, _args, changes) =>
		Stream.runForEach(changes, ({ html }) =>
			Effect.sync(() => {
				node.innerHTML = html
			}),
		).pipe(Effect.as(Component.noop)),
)

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const MarkdownRendererFullProps = Schema.Struct({
	content: Schema.String,
	preserveSingleLineBreaks: Schema.optional(Schema.Boolean),
	preserveXmlTags: Schema.optional(Schema.Boolean),
	streaming: Schema.optional(Schema.Boolean),
	// Render `@.humanlayer/tasks/<slug>/<file>` mentions as artifact previews and chips.
	artifactMentions: Schema.optional(Schema.Boolean),
	// `use(SessionDetailContext)?.session.task_id`, read by the artifact elements inside: null outside a session.
	sessionTaskId: Schema.NullOr(Schema.String),
})

// `sessionDetail.artifactPanel.handleArtifactClick(artifactId)`, from the artifact elements inside.
export const MarkdownRendererFullEvents = UiSchema.TaggedEnum({ RequestedOpenArtifact: { artifactId: Schema.String } })

const MarkdownRendererFullMessage = UiSchema.TaggedEnum({
	RequestedOpenArtifactFromMarkdown: { artifactId: Schema.String },
	ClickedLinkWithModifier: { href: Schema.String },
})

type Msg = typeof MarkdownRendererFullMessage.Type
type H = Html.H<Msg>
type Content = View.Content<Msg, never>
type Child = Content | string

const OpenExternalLink = Command.make(
	'app/markdown-renderer-full/OpenExternalLink',
	{ args: { href: Schema.String } },
	({ href }) => Effect.tryPromise(() => openExternalUrl(href)).pipe(Effect.ignore, Effect.as(Component.noop)),
)

const LINK_CLASS = 'text-accent underline hover:text-accent/80 transition-colors'
const BLOCKED_IMAGE_CLASS =
	'inline-block bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400 px-3 py-1 rounded text-sm'

// ---------------------------------------------------------------------------
// URLs: rehype-sanitize, then rehype-harden
// ---------------------------------------------------------------------------

const SANITIZED_HREF_SCHEMES: ReadonlyArray<string> = ['http', 'https', 'irc', 'ircs', 'mailto', 'xmpp', 'tel']
const SANITIZED_SRC_SCHEMES: ReadonlyArray<string> = ['http', 'https']

// rehype-sanitize: an absolute URL whose scheme is not on the list loses the attribute.
const survivesSanitize = (url: string, isImage: boolean): boolean => {
	const end = url.search(/[:/?#]/)
	if (end === -1 || url[end] !== ':') {
		return true
	}
	return (isImage ? SANITIZED_SRC_SCHEMES : SANITIZED_HREF_SCHEMES).includes(url.slice(0, end).toLowerCase())
}

type ResolvedUrl = { readonly kind: 'ok'; readonly url: string } | { readonly kind: 'blocked'; readonly shown: string }

const resolveUrl = (url: string | undefined, isImage: boolean): ResolvedUrl => {
	const sanitized = url !== undefined && survivesSanitize(url, isImage) ? url : undefined
	const hardened = hardenUrl(sanitized, isImage)
	return hardened === null ? { kind: 'blocked', shown: String(sanitized) } : { kind: 'ok', url: hardened }
}

// micromark's `normalizeUri`: what remark-rehype wrote for a destination.
export const normalizeUri = (value: string): string => {
	const result: Array<string> = []
	let start = 0
	let index = 0
	while (index < value.length) {
		const code = value.charCodeAt(index)
		let replacement = ''
		if (code === 37 && /^[\da-f]{2}$/i.test(value.slice(index + 1, index + 3))) {
			index++
			continue
		}
		if (code < 128) {
			if (!/[!#$&-;=?-Z_a-z~]/.test(String.fromCharCode(code))) {
				replacement = String.fromCharCode(code)
			}
		} else if (code > 55295 && code < 57344) {
			const next = value.charCodeAt(index + 1)
			if (code < 56320 && next > 56319 && next < 57344) {
				replacement = String.fromCharCode(code, next)
				index++
			} else {
				replacement = '�'
			}
		} else {
			replacement = String.fromCharCode(code)
		}
		if (replacement !== '') {
			result.push(value.slice(start, index), encodeURIComponent(replacement))
			start = index + 1
			replacement = ''
		}
		index++
	}
	return result.join('') + value.slice(start)
}

// ---------------------------------------------------------------------------
// Raw HTML: rehype-raw then rehype-sanitize's default schema
// ---------------------------------------------------------------------------

const ALLOWED_TAGS = new Set([
	'a',
	'b',
	'blockquote',
	'br',
	'code',
	'dd',
	'del',
	'details',
	'div',
	'dl',
	'dt',
	'em',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'hr',
	'i',
	'img',
	'input',
	'ins',
	'kbd',
	'li',
	'ol',
	'p',
	'picture',
	'pre',
	'q',
	'rp',
	'rt',
	'ruby',
	's',
	'samp',
	'section',
	'source',
	'span',
	'strike',
	'strong',
	'sub',
	'summary',
	'sup',
	'table',
	'tbody',
	'td',
	'tfoot',
	'th',
	'thead',
	'tr',
	'tt',
	'ul',
	'var',
])

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'source'])

const ALLOWED_ATTRIBUTES = new Set([
	'abbr',
	'accept',
	'align',
	'alt',
	'axis',
	'border',
	'cellpadding',
	'cellspacing',
	'char',
	'charoff',
	'charset',
	'checked',
	'clear',
	'colspan',
	'color',
	'cols',
	'compact',
	'coords',
	'datetime',
	'dir',
	'frame',
	'headers',
	'height',
	'hreflang',
	'id',
	'ismap',
	'itemprop',
	'label',
	'lang',
	'maxlength',
	'media',
	'multiple',
	'name',
	'noshade',
	'nowrap',
	'open',
	'prompt',
	'readonly',
	'rev',
	'rowspan',
	'rows',
	'rules',
	'scope',
	'selected',
	'shape',
	'size',
	'span',
	'start',
	'summary',
	'tabindex',
	'title',
	'usemap',
	'valign',
	'value',
	'width',
	'aria-describedby',
	'aria-label',
	'aria-labelledby',
	'href',
	'src',
	'cite',
	'srcset',
])

const CLOBBERED = new Set(['id', 'name', 'aria-describedby', 'aria-labelledby'])

const RAW_TOKEN =
	/<!--[\s\S]*?-->|<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|<[!?][^>]*>/g
const RAW_ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

type RawToken =
	| { readonly kind: 'text'; readonly value: string }
	| {
			readonly kind: 'open'
			readonly tag: string
			readonly attrs: ReadonlyMap<string, string>
			readonly selfClosing: boolean
	  }
	| { readonly kind: 'close'; readonly tag: string }

const decodeEntities = (value: string): string => {
	if (!value.includes('&')) {
		return value
	}
	const area = document.createElement('textarea')
	area.innerHTML = value
	return area.value
}

const tokenizeRaw = (source: string): ReadonlyArray<RawToken> => {
	const tokens: Array<RawToken> = []
	let last = 0
	let skipUntilScriptEnd = false
	for (const match of source.matchAll(RAW_TOKEN)) {
		const [whole, slash, name, attributes, selfClose] = match
		const before = source.slice(last, match.index)
		last = match.index + whole.length
		if (skipUntilScriptEnd) {
			if (slash === '/' && name?.toLowerCase() === 'script') {
				skipUntilScriptEnd = false
			}
			continue
		}
		if (before !== '') {
			tokens.push({ kind: 'text', value: decodeEntities(before) })
		}
		if (name === undefined) {
			continue
		}
		const tag = name.toLowerCase()
		if (slash === '/') {
			tokens.push({ kind: 'close', tag })
			continue
		}
		if (tag === 'script') {
			skipUntilScriptEnd = true
			continue
		}
		const attrs = new Map<string, string>()
		for (const attribute of (attributes ?? '').matchAll(RAW_ATTRIBUTE)) {
			const [, key, doubleQuoted, singleQuoted, bare] = attribute
			if (key !== undefined) {
				attrs.set(key.toLowerCase(), decodeEntities(doubleQuoted ?? singleQuoted ?? bare ?? ''))
			}
		}
		tokens.push({ kind: 'open', tag, attrs, selfClosing: selfClose === '/' || VOID_TAGS.has(tag) })
	}
	const rest = source.slice(last)
	if (rest !== '' && !skipUntilScriptEnd) {
		tokens.push({ kind: 'text', value: decodeEntities(rest) })
	}
	return tokens
}

// The attributes rehype-sanitize's default schema keeps: ids and names are prefixed, classes are the few it allows.
const sanitizeAttributes = (tag: string, attrs: ReadonlyMap<string, string>): Map<string, string> => {
	const kept = new Map<string, string>()
	for (const [name, value] of attrs) {
		if (name === 'class') {
			const allowed =
				(tag === 'code' && /^language-./.test(value)) ||
				(tag === 'li' && value === 'task-list-item') ||
				((tag === 'ul' || tag === 'ol') && value === 'contains-task-list') ||
				(tag === 'h2' && value === 'sr-only') ||
				(tag === 'section' && value === 'footnotes') ||
				(tag === 'a' && value === 'data-footnote-backref')
			if (allowed) {
				kept.set('class', value)
			}
			continue
		}
		if (!ALLOWED_ATTRIBUTES.has(name)) {
			continue
		}
		if (name === 'href' && tag !== 'a') {
			continue
		}
		if (name === 'src' && tag !== 'img') {
			continue
		}
		if (name === 'cite' && !['blockquote', 'del', 'ins', 'q'].includes(tag)) {
			continue
		}
		kept.set(name, CLOBBERED.has(name) ? `user-content-${value}` : value)
	}
	return kept
}

// ---------------------------------------------------------------------------
// The fold
// ---------------------------------------------------------------------------

interface Context {
	readonly h: H
	readonly sessionTaskId: string | null
	readonly maths: ReadonlyArray<string>
	readonly definitions: ReadonlyMap<string, Definition>
	readonly footnoteDefinitions: ReadonlyMap<string, FootnoteDefinition>
	readonly footnoteOrder: Array<string>
	readonly footnoteCounts: Map<string, number>
	readonly preserveXmlTags: boolean
	// The keys of the child components drawn so far.
	counts: { code: number; artifact: number; math: number }
}

const CLOBBER_PREFIX = 'user-content-'

// The `hName` and `hProperties` a remark plugin left on a node's `data` for remark-rehype.
const hastNameOf = (node: { readonly data?: unknown }): string | undefined => {
	const { data } = node
	return typeof data === 'object' && data !== null && 'hName' in data && typeof data.hName === 'string'
		? data.hName
		: undefined
}

const hastPropertyOf = (node: { readonly data?: unknown }, name: string): string => {
	const { data } = node
	if (typeof data !== 'object' || data === null || !('hProperties' in data)) {
		return ''
	}
	const { hProperties } = data
	if (typeof hProperties !== 'object' || hProperties === null || !(name in hProperties)) {
		return ''
	}
	const value: unknown = Object.entries(hProperties).find(([key]) => key === name)?.[1]
	return typeof value === 'string' ? value : ''
}

// An open element while raw HTML is being balanced across sibling nodes.
interface Frame {
	readonly tag: string | null
	readonly attrs: ReadonlyMap<string, string>
	readonly children: Array<Child>
}

const textOf = (children: ReadonlyArray<Child>): string =>
	children.map((child) => (typeof child === 'string' ? child : '')).join('')

// `li({ children })`: a leading whitespace-only text node is dropped so numbered lists do not break after the marker.
const withoutLeadingWhitespace = (children: ReadonlyArray<Child>): ReadonlyArray<Child> => {
	const [first, ...rest] = children
	return typeof first === 'string' && first.trim() === '' ? rest : children
}

const mathContent = (ctx: Context, latex: string, displayMode: boolean): Content => {
	const host = katexHostOf(latex, displayMode)
	ctx.counts.math += 1
	return ctx.h.span
		.key(`math-${ctx.counts.math}`)
		.class(host.class)
		.attrs(Object.fromEntries(host.attrs))
		.onMount(SetKatexHtml({ html: host.inner }))
}

// The inline code of streamdown's default `code`.
const inlineCode = (h: H, value: ReadonlyArray<Child>): Content =>
	h.code
		.attr('data-streamdown', 'inline-code')
		.class('rounded bg-muted px-1.5 py-0.5 font-mono text-sm')
		.children(value)

// The `a` override: harden swaps a link it blocks for a marker, and a meta or ctrl click opens a desktop browser.
const linkContent = (ctx: Context, url: string | undefined, children: ReadonlyArray<Child>): ReadonlyArray<Child> => {
	const { h } = ctx
	const resolved = resolveUrl(url, false)
	if (resolved.kind === 'blocked') {
		return [
			h.span
				.class('text-gray-500')
				.attr('title', `Blocked URL: ${resolved.shown}`)
				.children(children, ' [blocked]'),
		]
	}
	const { url: href } = resolved
	return [
		h.a
			.attrs({ href, target: '_blank', rel: 'noopener noreferrer' })
			.class(LINK_CLASS)
			.on(
				'click',
				(event) =>
					(event.meta || event.ctrl) && href !== '' && isDesktop()
						? MarkdownRendererFullMessage.ClickedLinkWithModifier({ href })
						: undefined,
				{ preventDefault: true },
			)
			.children(children),
	]
}

// The `img` override: a plain image, or harden's marker for one it blocks.
const imageContent = (
	ctx: Context,
	url: string | undefined,
	alt: string | undefined,
	title: string | undefined,
	extra?: ReadonlyMap<string, string>,
): ReadonlyArray<Child> => {
	const { h } = ctx
	const resolved = resolveUrl(url, true)
	if (resolved.kind === 'blocked') {
		return [
			h.span
				.class(BLOCKED_IMAGE_CLASS)
				.children(`[Image blocked: ${alt === undefined || alt === '' ? 'No description' : alt}]`),
		]
	}
	const image = h.img.attr('src', resolved.url).attr('alt', alt).attr('title', title)
	return [extra === undefined ? image : image.attrs(Object.fromEntries(extra))]
}

const artifactElement = (ctx: Context, path: string, alt: string | undefined): Content => {
	ctx.counts.artifact += 1
	return TaskArtifactMarkdownElement(ctx.h, {
		key: `artifact-${ctx.counts.artifact}`,
		props: { path, alt, sessionTaskId: ctx.sessionTaskId },
		onEmit: {
			RequestedOpenArtifact: ({ artifactId }) =>
				MarkdownRendererFullMessage.RequestedOpenArtifactFromMarkdown({ artifactId }),
		},
	})
}

// Text with the math marks it holds drawn as KaTeX.
const foldText = (ctx: Context, value: string): ReadonlyArray<Child> =>
	value.split(new RegExp(MATH_MARK.source, 'g')).flatMap((part, index): ReadonlyArray<Child> => {
		if (index % 2 === 0) {
			return part === '' ? [] : [part]
		}
		const latex = ctx.maths[Number(part)]
		return latex === undefined ? [] : [mathContent(ctx, latex, false)]
	})

// A paragraph around a lone image is streamdown's fragment: no `p`.
const isLoneImage = (node: { readonly children: ReadonlyArray<PhrasingContent> }): boolean => {
	const [only] = node.children
	return node.children.length === 1 && only !== undefined && only.type === 'image'
}

const foldList = (ctx: Context, node: Extract<RootContent, { type: 'list' }>): ReadonlyArray<Child> => {
	const { h } = ctx
	const isTaskList = node.children.some((item) => typeof item.checked === 'boolean')
	const loose = listLoose(node)
	const items = node.children.map((item) => foldListItem(ctx, item, loose))
	if (node.ordered === true) {
		return [
			h.ol
				.attr('start', typeof node.start === 'number' && node.start !== 1 ? String(node.start) : undefined)
				.class(cn('list-inside list-decimal whitespace-normal [li_&]:pl-6', isTaskList && 'contains-task-list'))
				.attr('data-streamdown', 'ordered-list')
				.children(items),
		]
	}
	return [
		h.ul
			.class(cn('list-inside list-disc whitespace-normal [li_&]:pl-6', isTaskList && 'contains-task-list'))
			.attr('data-streamdown', 'unordered-list')
			.children(items),
	]
}

const listItemLoose = (item: ListItem): boolean =>
	item.spread === null || item.spread === undefined ? item.children.length > 1 : item.spread

const listLoose = (list: Extract<RootContent, { type: 'list' }>): boolean =>
	list.spread === true || list.children.some(listItemLoose)

// mdast-util-to-hast's `listItem`: a tight item's paragraph is drawn as its inline content, and a task item starts with a checkbox.
const foldListItem = (ctx: Context, item: ListItem, loose: boolean): Content => {
	const { h } = ctx
	const children: Array<Child> = []
	const checkbox: Array<Child> =
		typeof item.checked === 'boolean'
			? [h.input.attrs({ type: 'checkbox' }).disabled(true).checked(item.checked)]
			: []
	const [first] = item.children
	const blocks: ReadonlyArray<RootContent> =
		checkbox.length > 0 && first?.type !== 'paragraph'
			? [{ type: 'paragraph', children: [] }, ...item.children]
			: item.children
	let checkboxPending = checkbox.length > 0
	for (const block of blocks) {
		if (block.type === 'paragraph') {
			const inline = foldChildren(ctx, block.children)
			const space: ReadonlyArray<Child> = inline.length > 0 ? [' '] : []
			const lead: ReadonlyArray<Child> = checkboxPending ? [...checkbox, ...space] : []
			checkboxPending = false
			if (loose) {
				children.push(h.p.children([...lead, ...inline]))
			} else {
				children.push(...lead, ...inline)
			}
			continue
		}
		children.push(...foldNode(ctx, block))
	}
	return h.li.children(withoutLeadingWhitespace(children))
}

const foldTable = (ctx: Context, node: Table): ReadonlyArray<Child> => {
	const { h } = ctx
	const cell = (cellNode: TableCell, header: boolean): Content =>
		(header ? h.th : h.td).children(foldChildren(ctx, cellNode.children))
	const [head, ...body] = node.children
	return [
		h.table.children(
			head === undefined ? [] : [h.thead.children(h.tr.children(head.children.map((c) => cell(c, true))))],
			body.length > 0
				? [h.tbody.children(body.map((row) => h.tr.children(row.children.map((c) => cell(c, false)))))]
				: [],
		),
	]
}

// `pre` of the React file: mermaid and task-artifact fences go to their own renderers, every other fence is Pierre's.
const foldCode = (ctx: Context, node: Extract<RootContent, { type: 'code' }>): ReadonlyArray<Child> => {
	const { h } = ctx
	const language =
		node.lang === null || node.lang === undefined
			? undefined
			: /language-([\w-]+)/.exec(`language-${node.lang}`)?.[1]
	if (node.lang === 'math') {
		return [mathContent(ctx, node.value, true)]
	}
	ctx.counts.code += 1
	const index = ctx.counts.code
	// The hast text of a fence ends with a newline.
	const text = node.value === '' ? '' : `${node.value}\n`
	if (language === 'mermaid') {
		return [
			LazyMermaidDiagram(h, {
				key: `mermaid-${index}`,
				props: { code: text },
				fallback: () => h.div.class('animate-pulse bg-muted rounded h-24'),
			}),
		]
	}
	if (language === 'task-artifact') {
		return [
			TaskArtifactViewer(h, {
				key: `task-artifact-${index}`,
				props: { filePath: text.trim(), sessionTaskId: ctx.sessionTaskId },
				onEmit: {
					RequestedOpenArtifact: ({ artifactId }) =>
						MarkdownRendererFullMessage.RequestedOpenArtifactFromMarkdown({ artifactId }),
				},
			}),
		]
	}
	return [
		h.div
			.class('group relative sd-code-wrap')
			.children(
				CodeCopyButton(h, { key: `copy-${index}`, props: { code: node.value } }),
				PierreCodeFence(h, { key: `fence-${index}`, props: { code: node.value, language } }),
			),
	]
}

const LazyMermaidDiagram = Component.lazy('MarkdownFullMermaidDiagram', () =>
	import('@humanlayer/ui/components/mermaid-diagram.ui').then((module) => module.MermaidDiagram),
)

const referenceRevert = (
	node: Extract<RootContent, { type: 'linkReference' | 'imageReference' }>,
	inner: ReadonlyArray<Child>,
): ReadonlyArray<Child> => {
	if (node.type === 'imageReference') {
		const alt = `![${node.alt ?? ''}`
		if (node.referenceType === 'full') {
			return [alt, `][${node.label ?? ''}]`]
		}
		return [alt, node.referenceType === 'collapsed' ? '][]' : ']']
	}
	if (node.referenceType === 'full') {
		return ['[', ...inner, `][${node.label ?? ''}]`]
	}
	return ['[', ...inner, node.referenceType === 'collapsed' ? '][]' : ']']
}

const foldInlineNode = (ctx: Context, node: RootContent): ReadonlyArray<Child> => {
	const { h } = ctx
	switch (node.type) {
		case 'text':
			return foldText(ctx, node.value)
		case 'emphasis': {
			if (hastNameOf(node) === TASK_ARTIFACT_MENTION_TAG) {
				return [artifactElement(ctx, hastPropertyOf(node, 'path'), undefined)]
			}
			return [h.em.children(foldChildren(ctx, node.children))]
		}
		case 'strong':
			return [
				h.span
					.class('font-semibold')
					.attr('data-streamdown', 'strong')
					.children(foldChildren(ctx, node.children)),
			]
		case 'delete':
			return [h.del.children(foldChildren(ctx, node.children))]
		case 'inlineCode':
			return [CommandToken(h).children(node.value)]
		case 'break':
			return [h.br, '\n']
		case 'link':
			return linkContent(ctx, normalizeUri(node.url), foldChildren(ctx, node.children))
		case 'image': {
			if (hastNameOf(node) === TASK_ARTIFACT_IMAGE_TAG) {
				return [artifactElement(ctx, hastPropertyOf(node, 'path'), node.alt ?? '')]
			}
			return imageContent(ctx, normalizeUri(node.url), node.alt ?? undefined, node.title ?? undefined)
		}
		case 'linkReference': {
			const inner = foldChildren(ctx, node.children)
			const definition = ctx.definitions.get(normalizeIdentifier(node.identifier))
			return definition === undefined
				? referenceRevert(node, inner)
				: linkContent(ctx, normalizeUri(definition.url), inner)
		}
		case 'imageReference': {
			const definition = ctx.definitions.get(normalizeIdentifier(node.identifier))
			return definition === undefined
				? referenceRevert(node, [])
				: imageContent(ctx, normalizeUri(definition.url), node.alt ?? undefined, definition.title ?? undefined)
		}
		case 'footnoteReference': {
			const id = node.identifier.toUpperCase()
			const safeId = normalizeUri(id.toLowerCase())
			const known = ctx.footnoteCounts.get(id)
			if (known === undefined) {
				ctx.footnoteOrder.push(id)
			}
			const reuse = (known ?? 0) + 1
			ctx.footnoteCounts.set(id, reuse)
			const counter = ctx.footnoteOrder.indexOf(id) + 1
			return [
				h.sup
					.class('text-sm')
					.attr('data-streamdown', 'superscript')
					.children(
						h.a
							.attrs({
								href: `#${CLOBBER_PREFIX}fn-${safeId}`,
								target: '_blank',
								rel: 'noopener noreferrer',
							})
							.class(LINK_CLASS)
							.children(String(counter)),
					),
			]
		}
		case 'html':
			return foldRawHtml(ctx, node.value)
		default:
			return []
	}
}

const foldRawHtml = (ctx: Context, value: string): ReadonlyArray<Child> =>
	foldChildrenWith(ctx, [{ type: 'html', value }])

const foldBlock = (ctx: Context, node: RootContent): ReadonlyArray<Child> => {
	const { h } = ctx
	switch (node.type) {
		case 'paragraph': {
			const inline = foldChildren(ctx, node.children)
			return isLoneImage(node) ? inline : [h.p.children(inline)]
		}
		case 'heading': {
			const element = h[`h${node.depth}`]
			return [element.children(`${'#'.repeat(node.depth)} `, foldChildren(ctx, node.children))]
		}
		case 'thematicBreak':
			return [h.hr.class('my-6 border-border').attr('data-streamdown', 'horizontal-rule')]
		case 'blockquote':
			return [
				h.blockquote
					.class('my-4 border-muted-foreground/30 border-l-4 pl-4 text-muted-foreground italic')
					.attr('data-streamdown', 'blockquote')
					.children(foldChildren(ctx, node.children)),
			]
		case 'list':
			return foldList(ctx, node)
		case 'table':
			return foldTable(ctx, node)
		case 'code':
			return foldCode(ctx, node)
		case 'definition':
		case 'footnoteDefinition':
		case 'yaml':
			return []
		case 'html':
			return foldRawHtml(ctx, node.value)
		default:
			return foldInlineNode(ctx, node)
	}
}

// One mdast node: block or inline, whichever it is.
const foldNode = (ctx: Context, node: RootContent): ReadonlyArray<Child> => {
	switch (node.type) {
		case 'paragraph':
		case 'heading':
		case 'thematicBreak':
		case 'blockquote':
		case 'list':
		case 'table':
		case 'code':
		case 'definition':
		case 'footnoteDefinition':
		case 'yaml':
			return foldBlock(ctx, node)
		default:
			return foldInlineNode(ctx, node)
	}
}

// ---------------------------------------------------------------------------
// Raw HTML elements: the tags rehype-sanitize allows, drawn the way the React file's components draw them
// ---------------------------------------------------------------------------

const rawElement = (
	ctx: Context,
	tag: string,
	rawAttrs: ReadonlyMap<string, string>,
	children: ReadonlyArray<Child>,
): ReadonlyArray<Child> => {
	const { h } = ctx
	const attrs = sanitizeAttributes(tag, rawAttrs)
	const plain = (names: ReadonlyArray<string>) =>
		Object.fromEntries([...attrs].filter(([name]) => !names.includes(name)))
	switch (tag) {
		case 'a':
			return linkContent(ctx, attrs.get('href'), children)
		case 'img':
			return imageContent(
				ctx,
				attrs.get('src'),
				attrs.get('alt'),
				attrs.get('title'),
				new Map([...attrs].filter(([name]) => !['src', 'alt', 'title'].includes(name))),
			)
		case 'br':
			return [h.br]
		case 'hr':
			return [h.hr.class('my-6 border-border').attr('data-streamdown', 'horizontal-rule')]
		case 'input':
			return [h.input.attrs({ type: 'checkbox' }).disabled(true).checked(attrs.has('checked'))]
		case 'strong':
			return [h.span.class('font-semibold').attr('data-streamdown', 'strong').children(children)]
		case 'sup':
			return [h.sup.class('text-sm').attr('data-streamdown', 'superscript').attrs(plain([])).children(children)]
		case 'sub':
			return [h.sub.class('text-sm').attr('data-streamdown', 'subscript').attrs(plain([])).children(children)]
		case 'code':
			return [inlineCode(h, children)]
		case 'pre':
			return [
				h.div.class('group relative sd-code-wrap').children(
					CodeCopyButton(h, {
						key: `copy-raw-${++ctx.counts.code}`,
						props: { code: textOf(children).replace(/\n$/, '') },
					}),
					PierreCodeFence(h, {
						key: `fence-raw-${ctx.counts.code}`,
						props: { code: textOf(children).replace(/\n$/, ''), language: undefined },
					}),
				),
			]
		case 'blockquote':
			return [
				h.blockquote
					.class('my-4 border-muted-foreground/30 border-l-4 pl-4 text-muted-foreground italic')
					.attr('data-streamdown', 'blockquote')
					.attrs(plain([]))
					.children(children),
			]
		case 'ul':
			return [
				h.ul
					.class(cn('list-inside list-disc whitespace-normal [li_&]:pl-6', attrs.get('class')))
					.attr('data-streamdown', 'unordered-list')
					.attrs(plain(['class']))
					.children(children),
			]
		case 'ol':
			return [
				h.ol
					.class(cn('list-inside list-decimal whitespace-normal [li_&]:pl-6', attrs.get('class')))
					.attr('data-streamdown', 'ordered-list')
					.attrs(plain(['class']))
					.children(children),
			]
		case 'li':
			return [h.li.attrs(plain(['class'])).children(withoutLeadingWhitespace(children))]
		case 'h1':
		case 'h2':
		case 'h3':
		case 'h4':
		case 'h5':
		case 'h6':
			return [
				h
					.el(tag)
					.attrs(plain(['class']))
					.children(`${'#'.repeat(Number(tag.slice(1)))} `, children),
			]
		default:
			return [h.el(tag).attrs(plain([])).children(children)]
	}
}

const closeFrame = (ctx: Context, frame: Frame): ReadonlyArray<Child> =>
	frame.tag === null ? frame.children : rawElement(ctx, frame.tag, frame.attrs, frame.children)

// A list of sibling nodes, where raw HTML open and close tags in separate nodes enclose the nodes between them.
const foldChildrenWith = (ctx: Context, nodes: ReadonlyArray<RootContent>): ReadonlyArray<Child> => {
	const stack: Array<Frame> = [{ tag: null, attrs: new Map(), children: [] }]
	const top = (): Frame => stack[stack.length - 1] ?? { tag: null, attrs: new Map(), children: [] }
	const closeTop = () => {
		const frame = stack.pop()
		if (frame !== undefined) {
			top().children.push(...closeFrame(ctx, frame))
		}
	}
	for (const node of nodes) {
		if (node.type !== 'html') {
			top().children.push(...foldNode(ctx, node))
			continue
		}
		for (const token of tokenizeRaw(node.value)) {
			switch (token.kind) {
				case 'text':
					top().children.push(token.value)
					break
				case 'open':
					if (!ALLOWED_TAGS.has(token.tag)) {
						break
					}
					if (token.selfClosing) {
						top().children.push(...rawElement(ctx, token.tag, token.attrs, []))
					} else {
						stack.push({ tag: token.tag, attrs: token.attrs, children: [] })
					}
					break
				case 'close':
					if (stack.some((frame) => frame.tag === token.tag)) {
						while (top().tag !== token.tag) {
							closeTop()
						}
						closeTop()
					}
					break
			}
		}
	}
	while (stack.length > 1) {
		closeTop()
	}
	return stack[0]?.children ?? []
}

const foldChildren = (ctx: Context, nodes: ReadonlyArray<RootContent>): ReadonlyArray<Child> =>
	foldChildrenWith(ctx, nodes)

// The footnotes section remark-rehype adds after the document: referenced definitions in reference order, each ending in a back link.
const foldFootnotes = (ctx: Context): ReadonlyArray<Child> => {
	const { h } = ctx
	const items = ctx.footnoteOrder.flatMap((id, index): ReadonlyArray<Child> => {
		const definition = ctx.footnoteDefinitions.get(id)
		if (definition === undefined) {
			return []
		}
		const safeId = normalizeUri(id.toLowerCase())
		const references = ctx.footnoteCounts.get(id) ?? 1
		const backreferences = Array.from(
			{ length: references },
			(_, reference): Child =>
				h.a
					.attrs({
						href: `#${CLOBBER_PREFIX}fnref-${safeId}${reference > 0 ? `-${reference + 1}` : ''}`,
						target: '_blank',
						rel: 'noopener noreferrer',
					})
					.class(LINK_CLASS)
					.children(
						'↩',
						reference > 0
							? h.sup
									.class('text-sm')
									.attr('data-streamdown', 'superscript')
									.children(String(reference + 1))
							: undefined,
					),
		).flatMap((link, reference) => (reference > 0 ? [' ', link] : [link]))
		const last = definition.children.at(-1)
		const content: Array<Child> = definition.children.flatMap((block): ReadonlyArray<Child> => {
			if (block === last && block.type === 'paragraph') {
				return [h.p.children(foldChildren(ctx, block.children), ' ', backreferences)]
			}
			return foldBlock(ctx, block)
		})
		if (last?.type !== 'paragraph') {
			content.push(...backreferences)
		}
		return [h.li.key(`footnote-${index}`).attr('id', `${CLOBBER_PREFIX}fn-${safeId}`).children(content)]
	})
	if (items.length === 0) {
		return []
	}
	return [
		h.section
			.attrs({ 'data-footnotes': '', class: 'footnotes' })
			.children(
				h.h2.children('## Footnotes'),
				h.ol
					.class('list-inside list-decimal whitespace-normal [li_&]:pl-6')
					.attr('data-streamdown', 'ordered-list')
					.children(items),
			),
	]
}

// The markdown body: the markdown the content holds, in streamdown's block container.
// Draw it as `MarkdownRendererFull(h, { props: { content, preserveSingleLineBreaks?, preserveXmlTags?, streaming?, artifactMentions?, sessionTaskId }, onEmit: { RequestedOpenArtifact: ({ artifactId }) => msg } })`.
// Deviations from streamdown: markdown is parsed as one document, not block by block, so a reference link may point to a
// definition in another block; with `streaming`, only code spans, `**`, `__` and `~~` are closed; raw HTML is rebuilt
// from its tags, so an element that opens in one block and closes in another encloses the blocks between them.
export const MarkdownRendererFull = Html.component({
	name: 'MarkdownRendererFull',
	props: MarkdownRendererFullProps,
	model: Schema.Struct({}),
	message: MarkdownRendererFullMessage,
	events: MarkdownRendererFullEvents,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		RequestedOpenArtifactFromMarkdown: ($, { artifactId }) =>
			$.emit(MarkdownRendererFullEvents.RequestedOpenArtifact({ artifactId })),
		ClickedLinkWithModifier: ($, { href }) => $.run(OpenExternalLink.make({ href })),
	},
	view: (h) => {
		const {
			content,
			preserveSingleLineBreaks = false,
			preserveXmlTags = false,
			streaming = false,
			artifactMentions = false,
			sessionTaskId,
		} = h.props
		const parsed = parseMarkdown({
			content,
			preserveSingleLineBreaks,
			preserveXmlTags,
			streaming,
			artifactMentions,
		})
		const ctx: Context = {
			h,
			sessionTaskId,
			maths: parsed.maths,
			definitions: parsed.definitions,
			footnoteDefinitions: parsed.footnoteDefinitions,
			footnoteOrder: [],
			footnoteCounts: new Map(),
			preserveXmlTags,
			counts: { code: 0, artifact: 0, math: 0 },
		}
		const blocks = foldChildren(ctx, parsed.root.children)
		return h.div
			.class('prose-terminal')
			.children(
				h.div
					.class('space-y-4 whitespace-normal [&>*:first-child]:mt-0 [&>*:last-child]:mb-0')
					.children(blocks, foldFootnotes(ctx)),
			)
	},
})
