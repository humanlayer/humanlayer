import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { eq, queryOnce } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'
import type { Element as HastElement, ElementContent, Root as HastRoot } from 'hast'
import type { Definition, FootnoteDefinition, ListItem, Nodes, PhrasingContent, Root, RootContent, Table } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

import { normalizeUri } from '@/components/MarkdownRendererFull.ui'
import { SyncBridge } from '@/effect-ui/bridge-keys'
import { queryStream } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { openExternalUrl } from '@/integrations/desktop/external-url'
import { isDesktop } from '@/lib/utils'
import { CopyButton } from '@/minimalist/components/CopyButton.ui'
import { TaskArtifactEmbed } from '@/minimalist/components/TaskArtifactEmbed.ui'
import { taskArtifactPaths } from '@/minimalist/lib/artifacts'
import { isMinimalistDark, systemDarkStream } from '@/minimalist/lib/color-scheme.ui'
import { renderDiagram } from '@/minimalist/lib/diagrams'
import { highlightCode } from '@/minimalist/lib/highlight'
import { type LinkTarget, linkTarget } from '@/minimalist/lib/links'
import { relink } from '@/minimalist/lib/thread-panel.ui'
import { openInTaskEffect } from '@/minimalist/lib/thread-panel.ui'
import { UiProvider } from '@/minimalist/lib/ui-state.ui'
import { getCloudOrigin } from '@/utils/artifact-links'

export const ORIGINS = {
	app: [window.location.origin, import.meta.env.VITE_PUBLIC_APP_ORIGIN].filter(Boolean) as string[],
	cloud: getCloudOrigin(),
}

/** A page of this app at the address anyone can open, when the build knows it. */
export function publicAppUrl(path: string) {
	const origin = import.meta.env.VITE_PUBLIC_APP_ORIGIN
	return origin ? new URL(path, origin).href : undefined
}

// react-markdown and the plugins it runs are React or unified packages this app does not depend on, so the text is parsed
// to mdast with the app's own `mdast-util-from-markdown` (remark-gfm's extensions), and the DOM that remark-rehype and
// react-markdown's two overrides (`a` and `pre`) produced is drawn by the fold below.

const CLOBBER_PREFIX = 'user-content-'

const PARSE_CACHE_SIZE = 64

type Msg = typeof ProseMessage.Type
type H = Html.H<Msg>
type Content = View.Content<Msg, never>
type Child = Content | string

interface Parsed {
	readonly root: Root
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

const parseCache = new Map<string, Parsed>()

const parseText = (text: string): Parsed => {
	const cached = parseCache.get(text)
	if (cached !== undefined) {
		return cached
	}
	const root = fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })
	const definitions = new Map<string, Definition>()
	const footnoteDefinitions = new Map<string, FootnoteDefinition>()
	collectDefinitions(root, definitions, footnoteDefinitions)
	const parsed = { root, definitions, footnoteDefinitions }
	if (parseCache.size >= PARSE_CACHE_SIZE) {
		const oldest = parseCache.keys().next().value
		if (oldest !== undefined) {
			parseCache.delete(oldest)
		}
	}
	parseCache.set(text, parsed)
	return parsed
}

// -- Messages ----------------------------------------------------------------------------------------------------------

export const ProseEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const ProseMessage = UiSchema.TaggedEnum({ RequestedToastCopy: { text: Schema.String } })

// -- Links -------------------------------------------------------------------------------------------------------------

const targetOf = (href: string | undefined): LinkTarget =>
	href ? linkTarget(href, ORIGINS) : ({ kind: 'none' } as const)

const OpenExternal = Command.make('app/minimalist/OpenProseExternal', { args: { href: Schema.String } }, ({ href }) =>
	Effect.promise(() => openExternalUrl(href)).pipe(Effect.as(Component.noop)),
)

const OpenAppPage = Command.make('app/minimalist/OpenProseAppPage', { args: { path: Schema.String } }, ({ path }) =>
	Effect.sync(relink).pipe(
		Effect.flatMap((state) => navigate({ href: path, state })),
		Effect.as(Component.noop),
	),
)

const OpenDocument = Command.make(
	'app/minimalist/OpenProseDocument',
	{ args: { artifactId: Schema.String, commentId: Schema.optional(Schema.String), href: Schema.String } },
	({ artifactId, commentId, href }) =>
		Effect.promise(async () => {
			const sync = readBridge(SyncBridge)
			return sync === null
				? undefined
				: await queryOnce((q) =>
						q
							.from({ doc: sync.artifactsMetadataCollection })
							.where(({ doc }) => eq(doc.id, artifactId))
							.findOne(),
					)
		}).pipe(
			// A document you can't see here (another organization's, or one that was deleted) opens where it lives.
			Effect.flatMap((doc) =>
				doc?.task_id
					? openInTaskEffect(doc.task_id, { artifactId: doc.id, commentId })
					: Effect.promise(() => openExternalUrl(href)),
			),
			Effect.as(Component.noop),
		),
)

const ProseLinkMessage = UiSchema.TaggedEnum({ ClickedLink: { modified: Schema.Boolean } })

/**
 * A link the agent or a teammate wrote. A document's page opens the document in its task's side panel, a page of this app
 * opens here, anything else in a new tab. A bare file path leads nowhere in a browser, so it stays text. The `body` slot
 * holds the link text.
 *   ProseLink(h, { key, props: { href }, slots: { body: [...] } })
 */
const ProseLink = Html.component({
	name: 'MinimalistProseLink',
	props: Schema.Struct({ href: Schema.optional(Schema.String) }),
	model: Schema.Struct({}),
	message: ProseLinkMessage,
	events: UiSchema.TaggedEnum({}),
	slots: ['body'],
}).make({
	init: () => ({}),
	update: {
		ClickedLink: ($, { modified }) => {
			const target = targetOf($.props.href)
			if (target.kind !== 'app' && target.kind !== 'document') {
				return $.model
			}
			// ⌘-click and friends open a new tab: the desktop app hands it to the browser.
			if (modified) {
				const publicHref = target.kind === 'document' ? target.href : publicAppUrl(target.path)
				if (publicHref) {
					return $.run(OpenExternal.make({ href: publicHref }))
				}
			}
			return target.kind === 'app'
				? $.run(OpenAppPage.make({ path: target.path }))
				: $.run(
						OpenDocument.make({
							artifactId: target.artifactId,
							commentId: target.commentId,
							href: target.href,
						}),
					)
		},
	},
	view: (h) => {
		const { href } = h.props
		const target = targetOf(href)
		if (target.kind === 'none') {
			return h.span.attr('title', href).children(h.slots.body)
		}
		if (target.kind === 'anchor') {
			return h.a.attr('href', target.href).children(h.slots.body)
		}
		if (target.kind === 'external') {
			return h.a.attrs({ href: target.href, target: '_blank', rel: 'noreferrer' }).children(h.slots.body)
		}
		return h.a
			.attr('href', target.kind === 'app' ? target.path : target.href)
			.on(
				'click',
				(click) => {
					const modified = click.meta || click.ctrl || click.shift || click.alt
					// Without the desktop app a modified click is the browser's: a new tab.
					return modified && !isDesktop() ? undefined : ProseLinkMessage.ClickedLink({ modified })
				},
				{ preventDefault: true },
			)
			.children(h.slots.body)
	},
})

// -- Diagrams ----------------------------------------------------------------------------------------------------------

const SetDiagramSvg = Mount.make(
	'SetDiagramSvg',
	{ args: { svg: Schema.String } },
	(node: HTMLElement, args, changes) =>
		Effect.sync(() => {
			node.innerHTML = args.svg
		}).pipe(
			Effect.andThen(
				Stream.runForEach(changes, ({ svg }) =>
					Effect.sync(() => {
						node.innerHTML = svg
					}),
				),
			),
			Effect.as(Component.noop),
		),
)

const DiagramDrawingMessage = UiSchema.TaggedEnum({
	ChangedDrawn: { failed: Schema.Boolean, svg: Schema.UndefinedOr(Schema.String) },
	RequestedToastCopy: { text: Schema.String },
})

const DiagramDrawingEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

/** A mermaid block drawn as its diagram. One that won't draw shows its source, so nothing is lost. */
const DiagramDrawing = Html.component({
	name: 'MinimalistProseDiagramDrawing',
	props: Schema.Struct({ source: Schema.String, dark: Schema.Boolean }),
	model: Schema.Struct({ failed: Schema.Boolean, svg: Schema.UndefinedOr(Schema.String) }),
	message: DiagramDrawingMessage,
	events: DiagramDrawingEvents,
}).make({
	init: () => ({ failed: false, svg: undefined }),
	update: {
		ChangedDrawn: ($, { failed, svg }) => $.evolve({ failed, svg }),
		RequestedToastCopy: ($, { text }) => $.emit(DiagramDrawingEvents.RequestedToast({ text })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('diagram', [props.source, props.dark], ([source, dark]) =>
			queryStream({
				queryKey: ['minimalist-diagram', source, dark],
				queryFn: () => renderDiagram(source, dark),
				staleTime: Number.POSITIVE_INFINITY,
				retry: false,
			}).pipe(
				Stream.map((drawn) => DiagramDrawingMessage.ChangedDrawn({ failed: drawn.isError, svg: drawn.data })),
			),
		),
	],
	view: (h, { failed, svg }) => {
		const { source } = h.props
		if (failed) {
			// The fragment of the React file: the source as a code block, then a note, both children of the prose.
			return h.div.style({ display: 'contents' }).children(
				h.div
					.key('source')
					.class('codeblock')
					.children(
						h.pre.children(h.code.children(source)),
						CopyButton(h, {
							key: 'copy-source',
							props: {
								text: () => source.replace(/\n$/, ''),
								label: 'Copy code',
								className: 'iconbtn copy-code',
							},
							onEmit: {
								RequestedToast: ({ text }) => DiagramDrawingMessage.RequestedToastCopy({ text }),
							},
						}),
					),
				h.div.key('note').class('diagram-note').children('Could not draw this diagram, so here is its source.'),
			)
		}
		return h.div.class('diagram').children(
			svg
				? h.div.key('svg').class('diagram-svg').onMount(SetDiagramSvg({ svg }))
				: h.div.key('wait').class('diagram-wait'),
			CopyButton(h, {
				key: 'copy-diagram',
				props: { text: () => source, label: 'Copy diagram source', className: 'iconbtn copy-code' },
				onEmit: { RequestedToast: ({ text }) => DiagramDrawingMessage.RequestedToastCopy({ text }) },
			}),
		)
	},
})

const ProseDiagramMessage = UiSchema.TaggedEnum({
	ChangedSystemDark: { systemDark: Schema.Boolean },
	RequestedToastDrawing: { text: Schema.String },
})

/** The diagram of a mermaid block, drawn for the theme the page shows: the `UiProvider`'s preference, and the system's for System. */
const ProseDiagram = Html.component({
	name: 'MinimalistProseDiagram',
	props: Schema.Struct({ source: Schema.String }),
	model: Schema.Struct({ systemDark: Schema.Boolean }),
	message: ProseDiagramMessage,
	events: ProseEvents,
	reads: { ui: { owner: UiProvider, optional: true } },
}).make({
	init: () => ({ systemDark: false }),
	update: {
		ChangedSystemDark: ($, { systemDark }) => $.evolve({ systemDark }),
		RequestedToastDrawing: ($, { text }) => $.emit(ProseEvents.RequestedToast({ text })),
	},
	subscriptions: () => [
		Subscription.make(
			'system-dark',
			systemDarkStream().pipe(Stream.map((systemDark) => ProseDiagramMessage.ChangedSystemDark({ systemDark }))),
		),
	],
	view: (h, { systemDark }) =>
		DiagramDrawing(h, {
			props: { source: h.props.source, dark: isMinimalistDark(h.reads.ui?.theme ?? 'system', systemDark) },
			onEmit: { RequestedToast: ({ text }) => ProseDiagramMessage.RequestedToastDrawing({ text }) },
		}),
})

// -- The fold ----------------------------------------------------------------------------------------------------------

interface Context {
	readonly h: H
	readonly definitions: ReadonlyMap<string, Definition>
	readonly footnoteDefinitions: ReadonlyMap<string, FootnoteDefinition>
	readonly footnoteOrder: Array<string>
	readonly footnoteCounts: Map<string, number>
	// The keys of the child components drawn so far.
	counts: { code: number; link: number; diagram: number }
}

// react-markdown's `defaultUrlTransform`.
const SAFE_PROTOCOL = /^(https?|ircs?|mailto|xmpp)$/i

const urlTransform = (value: string): string => {
	const colon = value.indexOf(':')
	const questionMark = value.indexOf('?')
	const numberSign = value.indexOf('#')
	const slash = value.indexOf('/')
	if (
		colon === -1 ||
		(slash !== -1 && colon > slash) ||
		(questionMark !== -1 && colon > questionMark) ||
		(numberSign !== -1 && colon > numberSign) ||
		SAFE_PROTOCOL.test(value.slice(0, colon))
	) {
		return value
	}
	return ''
}

// mdast-util-to-hast's `wrap`: a newline between nodes, and around them in a loose container.
const wrap = (nodes: ReadonlyArray<Child>, loose: boolean): ReadonlyArray<Child> => {
	const result: Array<Child> = []
	if (loose) {
		result.push('\n')
	}
	for (const [index, node] of nodes.entries()) {
		if (index > 0) {
			result.push('\n')
		}
		result.push(node)
	}
	if (loose && nodes.length > 0) {
		result.push('\n')
	}
	return result
}

// mdast-util-to-hast's `text`: spaces and tabs around a line ending go.
const trimLines = (value: string): string => value.replace(/[ \t]*(\r?\n|\r)[ \t]*/g, '$1')

const trimMarkdownSpaceStart = (value: string): string => value.replace(/^[\t\n\r ]+/, '')

const languageOf = (lang: string | null | undefined): string | undefined =>
	lang ? /^[^ \t]+(?=[ \t]|$)/.exec(lang)?.[0] : undefined

// The colored children of a fence's `code`, from the rehype step that colored it (`highlightCode`).
const coloredChildren = (language: string, text: string): ReadonlyArray<ElementContent> => {
	const code: HastElement = {
		type: 'element',
		tagName: 'code',
		properties: { className: [`language-${language}`] },
		children: [{ type: 'text', value: text }],
	}
	const tree: HastRoot = {
		type: 'root',
		children: [{ type: 'element', tagName: 'pre', properties: {}, children: [code] }],
	}
	highlightCode()(tree)
	return code.children
}

const foldHast = (h: H, node: ElementContent): Child => {
	if (node.type === 'text') {
		return node.value
	}
	if (node.type !== 'element') {
		return ''
	}
	const classes = node.properties.className
	const span = h.span.class(Array.isArray(classes) ? classes.map(String).join(' ') : undefined)
	return span.children(node.children.map((child) => foldHast(h, child)))
}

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

const linkContent = (ctx: Context, url: string | undefined, children: ReadonlyArray<Child>): ReadonlyArray<Child> => {
	ctx.counts.link += 1
	return [
		ProseLink(ctx.h, {
			key: `link-${ctx.counts.link}`,
			props: { href: url === undefined ? undefined : urlTransform(normalizeUri(url)) },
			slots: { body: children },
		}),
	]
}

const imageContent = (
	ctx: Context,
	url: string,
	alt: string | undefined,
	title: string | undefined,
): ReadonlyArray<Child> => {
	const src = urlTransform(normalizeUri(url))
	return [ctx.h.img.attrs({ src: src === '' ? undefined : src, alt: alt ?? '', title })]
}

const headings = (h: H) => [h.h1, h.h2, h.h3, h.h4, h.h5, h.h6]

const listItemLoose = (item: ListItem): boolean =>
	item.spread === null || item.spread === undefined ? item.children.length > 1 : item.spread

const listLoose = (list: Extract<RootContent, { type: 'list' }>): boolean =>
	list.spread === true || list.children.some(listItemLoose)

const foldList = (ctx: Context, node: Extract<RootContent, { type: 'list' }>): ReadonlyArray<Child> => {
	const { h } = ctx
	const isTaskList = node.children.some((item) => typeof item.checked === 'boolean')
	const loose = listLoose(node)
	const items = wrap(
		node.children.map((item) => foldListItem(ctx, item, loose)),
		true,
	)
	const list = node.ordered === true ? h.ol : h.ul
	return [
		list
			.attr(
				'start',
				node.ordered === true && typeof node.start === 'number' && node.start !== 1
					? String(node.start)
					: undefined,
			)
			.class(isTaskList ? 'contains-task-list' : undefined)
			.children(items),
	]
}

// mdast-util-to-hast's `listItem`: a tight item's paragraph is drawn as its inline content, and a task item starts with a checkbox.
const foldListItem = (ctx: Context, item: ListItem, loose: boolean): Content => {
	const { h } = ctx
	const task = typeof item.checked === 'boolean'
	const results: Array<{ readonly paragraph: boolean; readonly nodes: ReadonlyArray<Child> }> = []
	const checkbox: Array<Child> = task
		? [
				h.input
					.attrs({ type: 'checkbox' })
					.disabled(true)
					.checked(item.checked === true),
			]
		: []
	const [first] = item.children
	const blocks: ReadonlyArray<RootContent> =
		task && first?.type !== 'paragraph' ? [{ type: 'paragraph', children: [] }, ...item.children] : item.children
	let checkboxPending = task
	for (const block of blocks) {
		if (block.type === 'paragraph') {
			const inline = foldChildren(ctx, block.children)
			const lead: Array<Child> = checkboxPending ? [...checkbox] : []
			if (checkboxPending && inline.length > 0) {
				lead.push(' ')
			}
			checkboxPending = false
			results.push({ paragraph: true, nodes: [...lead, ...inline] })
			continue
		}
		for (const node of foldBlock(ctx, block)) {
			results.push({ paragraph: false, nodes: [node] })
		}
	}
	const children: Array<Child> = []
	for (const [index, result] of results.entries()) {
		if (loose || index !== 0 || !result.paragraph) {
			children.push('\n')
		}
		if (result.paragraph && !loose) {
			children.push(...result.nodes)
		} else {
			children.push(result.paragraph ? h.p.children(result.nodes) : (result.nodes[0] ?? ''))
		}
	}
	const tail = results.at(-1)
	if (tail && (loose || !tail.paragraph)) {
		children.push('\n')
	}
	return h.li.class(task ? 'task-list-item' : undefined).children(children)
}

const foldTable = (ctx: Context, node: Table): ReadonlyArray<Child> => {
	const { h } = ctx
	const row = (cells: Table['children'][number], header: boolean) =>
		h.tr.children(
			wrap(
				cells.children.map((cell, index) => {
					const align = node.align?.[index]
					const element = (header ? h.th : h.td).children(foldChildren(ctx, cell.children))
					return align ? element.style({ textAlign: align }) : element
				}),
				true,
			),
		)
	const [head, ...body] = node.children
	const sections: Array<Child> = []
	if (head !== undefined) {
		sections.push(h.thead.children(wrap([row(head, true)], true)))
	}
	if (body.length > 0) {
		sections.push(
			h.tbody.children(
				wrap(
					body.map((cells) => row(cells, false)),
					true,
				),
			),
		)
	}
	return [h.table.children(wrap(sections, true))]
}

// The `pre` override: task-artifact fences show their files, mermaid fences their diagram, any other fence a code block.
const foldCode = (ctx: Context, node: Extract<RootContent, { type: 'code' }>): ReadonlyArray<Child> => {
	const { h } = ctx
	const language = languageOf(node.lang)
	// The hast text of a fence ends with a newline.
	const text = node.value === '' ? '' : `${node.value}\n`
	if (language === 'task-artifact') {
		return taskArtifactPaths(text.replace(/\n$/, '')).map((path) =>
			TaskArtifactEmbed(h, { key: `embed-${path}`, props: { path } }),
		)
	}
	if (language === 'mermaid') {
		ctx.counts.diagram += 1
		return [
			ProseDiagram(h, {
				key: `diagram-${ctx.counts.diagram}`,
				props: { source: text.replace(/\n$/, '') },
				onEmit: { RequestedToast: ({ text: toast }) => ProseMessage.RequestedToastCopy({ text: toast }) },
			}),
		]
	}
	ctx.counts.code += 1
	const colored = language === undefined ? [] : coloredChildren(language, text)
	const code: ReadonlyArray<Child> =
		language === undefined || colored.length === 0 ? [text] : colored.map((child) => foldHast(h, child))
	return [
		h.div.class('codeblock').children(
			h.pre.children(h.code.class(language === undefined ? undefined : `language-${language}`).children(code)),
			CopyButton(h, {
				key: `copy-${ctx.counts.code}`,
				props: { text: () => text.replace(/\n$/, ''), label: 'Copy code', className: 'iconbtn copy-code' },
				onEmit: { RequestedToast: ({ text: toast }) => ProseMessage.RequestedToastCopy({ text: toast }) },
			}),
		),
	]
}

const foldInlineNode = (ctx: Context, node: RootContent): ReadonlyArray<Child> => {
	const { h } = ctx
	switch (node.type) {
		case 'text':
			return [trimLines(node.value)]
		case 'emphasis':
			return [h.em.children(foldChildren(ctx, node.children))]
		case 'strong':
			return [h.strong.children(foldChildren(ctx, node.children))]
		case 'delete':
			return [h.del.children(foldChildren(ctx, node.children))]
		case 'inlineCode':
			return [h.code.children(node.value.replace(/\r?\n|\r/g, ' '))]
		case 'break':
			return [h.br, '\n']
		case 'link':
			return linkContent(ctx, node.url, foldChildren(ctx, node.children))
		case 'image':
			return imageContent(ctx, node.url, node.alt ?? undefined, node.title ?? undefined)
		case 'linkReference': {
			const inner = foldChildren(ctx, node.children)
			const definition = ctx.definitions.get(normalizeIdentifier(node.identifier))
			return definition === undefined ? referenceRevert(node, inner) : linkContent(ctx, definition.url, inner)
		}
		case 'imageReference': {
			const definition = ctx.definitions.get(normalizeIdentifier(node.identifier))
			return definition === undefined
				? referenceRevert(node, [])
				: imageContent(ctx, definition.url, node.alt ?? undefined, definition.title ?? undefined)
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
				h.sup.children(
					h.a
						.attrs({
							href: `#${CLOBBER_PREFIX}fn-${safeId}`,
							id: `${CLOBBER_PREFIX}fnref-${safeId}${reuse > 1 ? `-${reuse}` : ''}`,
							'data-footnote-ref': 'true',
							'aria-describedby': 'footnote-label',
						})
						.children(String(counter)),
				),
			]
		}
		default:
			return []
	}
}

const foldBlock = (ctx: Context, node: RootContent): ReadonlyArray<Child> => {
	const { h } = ctx
	switch (node.type) {
		case 'paragraph':
			return [h.p.children(foldChildren(ctx, node.children))]
		case 'heading':
			return [(headings(h)[node.depth - 1] ?? h.h6).children(foldChildren(ctx, node.children))]
		case 'thematicBreak':
			return [h.hr]
		case 'blockquote':
			return [h.blockquote.children(wrap(foldBlocks(ctx, node.children), true))]
		case 'list':
			return foldList(ctx, node)
		case 'table':
			return foldTable(ctx, node)
		case 'code':
			return foldCode(ctx, node)
		case 'definition':
		case 'footnoteDefinition':
		case 'yaml':
		case 'html':
			return []
		default:
			return foldInlineNode(ctx, node)
	}
}

// The block nodes of a container, each as the one node mdast-util-to-hast made of it, so `wrap` can put newlines between them.
const foldBlocks = (ctx: Context, nodes: ReadonlyArray<RootContent>): ReadonlyArray<Child> =>
	nodes.flatMap((node) => foldBlock(ctx, node))

// Phrasing content: a break takes the spaces off the start of the text after it.
const foldChildren = (ctx: Context, nodes: ReadonlyArray<RootContent | PhrasingContent>): ReadonlyArray<Child> => {
	const result: Array<Child> = []
	for (const [index, node] of nodes.entries()) {
		const folded = [...foldBlock(ctx, node)]
		const [head] = folded
		if (index > 0 && nodes[index - 1]?.type === 'break' && typeof head === 'string') {
			folded[0] = trimMarkdownSpaceStart(head)
		}
		result.push(...folded)
	}
	return result
}

// remark-rehype's footer: the footnotes that were referenced, with a way back to each reference.
const foldFootnotes = (ctx: Context): ReadonlyArray<Child> => {
	const { h } = ctx
	const items = ctx.footnoteOrder.flatMap((id, index): ReadonlyArray<Child> => {
		const definition = ctx.footnoteDefinitions.get(id)
		if (definition === undefined) {
			return []
		}
		const safeId = normalizeUri(id.toLowerCase())
		const references = ctx.footnoteCounts.get(id) ?? 0
		const backreferences: Array<Child> = []
		for (let reference = 1; reference <= references; reference++) {
			if (backreferences.length > 0) {
				backreferences.push(' ')
			}
			backreferences.push(
				h.a
					.key(`back-${reference}`)
					.attrs({
						href: `#${CLOBBER_PREFIX}fnref-${safeId}${reference > 1 ? `-${reference}` : ''}`,
						'data-footnote-backref': '',
						'aria-label': `Back to reference ${index + 1}${reference > 1 ? `-${reference}` : ''}`,
					})
					.class('data-footnote-backref')
					.children('↩'),
			)
		}
		const blocks = definition.children
		const last = blocks.at(-1)
		const content: Array<Child> = blocks.flatMap(
			(block): ReadonlyArray<Child> =>
				block === last && block.type === 'paragraph'
					? [h.p.children(foldChildren(ctx, block.children), ' ', backreferences)]
					: foldBlock(ctx, block),
		)
		if (last?.type !== 'paragraph') {
			content.push(...backreferences)
		}
		return [h.li.key(`footnote-${index}`).attr('id', `${CLOBBER_PREFIX}fn-${safeId}`).children(wrap(content, true))]
	})
	if (items.length === 0) {
		return []
	}
	return [
		h.section
			.attrs({ 'data-footnotes': '' })
			.class('footnotes')
			.children(
				'\n',
				h.h2.attr('id', 'footnote-label').class('sr-only').children('Footnotes'),
				'\n',
				h.ol.children(wrap(items, true)),
				'\n',
			),
	]
}

/**
 * The markdown the agent or a teammate wrote: GitHub-flavored, with code colored by language, mermaid fences drawn as
 * diagrams, and ```task-artifact fences showing their files in place. A failed copy asks for a toast (`RequestedToast`).
 * A diagram follows the theme of a `UiProvider` above it, and the system's without one.
 *   Prose(h, { props: { text }, onEmit: { RequestedToast: ({ text }) => ... } })
 */
export const Prose = Html.component({
	name: 'MinimalistProse',
	props: Schema.Struct({ text: Schema.String }),
	model: Schema.Struct({}),
	message: ProseMessage,
	events: ProseEvents,
}).make({
	init: () => ({}),
	update: { RequestedToastCopy: ($, { text }) => $.emit(ProseEvents.RequestedToast({ text })) },
	view: (h) => {
		const parsed = parseText(h.props.text)
		const ctx: Context = {
			h,
			definitions: parsed.definitions,
			footnoteDefinitions: parsed.footnoteDefinitions,
			footnoteOrder: [],
			footnoteCounts: new Map(),
			counts: { code: 0, link: 0, diagram: 0 },
		}
		const blocks = foldBlocks(ctx, parsed.root.children)
		const footnotes = foldFootnotes(ctx)
		return h.div.class('prose').children(wrap(footnotes.length > 0 ? [...blocks, ...footnotes] : blocks, false))
	},
})
