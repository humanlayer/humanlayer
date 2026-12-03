import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html, type Markdown, MarkdownParser } from '@effect/ui/html'
import { createCodePlugin } from '@streamdown/code'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Check, Copy } from 'lucide'
// react-syntax-highlighter's own Prism (`refractor`) is a dependency of that package only: it is imported by its bun store path, so the
// token tree is the one the React block drew. SAFETY of the path: the store folder `.bun/node_modules` links every installed package.
import { refractor } from 'refractor/core'
import bash from 'refractor/bash'
import clojure from 'refractor/clojure'
import diff from 'refractor/diff'
import go from 'refractor/go'
import javascript from 'refractor/javascript'
import json from 'refractor/json'
import jsx from 'refractor/jsx'
import kotlin from 'refractor/kotlin'
import lua from 'refractor/lua'
import python from 'refractor/python'
import rust from 'refractor/rust'
import swift from 'refractor/swift'
import tsx from 'refractor/tsx'
import typescript from 'refractor/typescript'
import zig from 'refractor/zig'

import yaml from 'js-yaml'
import { bridgeStream, hasBridge, readBridge } from '../effect-ui/bridge'
import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { ThemeBridge } from '../effect-ui/theme-bridge'
import { themeToShikiInput } from '../lib/shiki-theme-mapping'
import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { CommandToken } from './command-token.ui'
import { CommentedLine, type CommentedLineAuthor } from './commented-line.ui'

/** Parse frontmatter from markdown content */
export function parseFrontmatter(content: string): { data: Record<string, unknown>; body: string } {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return { data: {}, body: content }

  try {
    const parsed = yaml.load(match[1] ?? '')
    const data = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
    return { data, body: match[2] ?? '' }
  } catch {
    return { data: {}, body: content }
  }
}


/** navigator.clipboard can reject silently in WKWebView; fall back to the legacy
 * textarea + execCommand path so copy works in the native app too. */
export async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // fall through to the legacy path
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  textarea.remove()
}


// react-markdown's `defaultUrlTransform`, copied so this module does not import a React-bound package.
const safeProtocol = /^(https?|ircs?|mailto|xmpp)$/i

const reactMarkdownDefaultUrlTransform = (value: string): string => {
  const colon = value.indexOf(':')
  const questionMark = value.indexOf('?')
  const numberSign = value.indexOf('#')
  const slash = value.indexOf('/')

  if (
    // If there is no protocol, it is relative.
    colon === -1 ||
    // If the first colon is after a `?`, `#`, or `/`, it is not a protocol.
    (slash !== -1 && colon > slash) ||
    (questionMark !== -1 && colon > questionMark) ||
    (numberSign !== -1 && colon > numberSign) ||
    // It is a protocol, it should be allowed.
    safeProtocol.test(value.slice(0, colon))
  ) {
    return value
  }

  return ''
}

export function markdownUrlTransform(url: string): string {
  if (url.startsWith('tauri://localhost/')) return url
  return reactMarkdownDefaultUrlTransform(url)
}

// react-markdown and streamdown cannot be used from here: they are React, and the parser and plugins they run on are not
// importable from this package. The body is parsed by `@effect/ui`'s MarkdownParser (CommonMark and GFM, no raw HTML), and
// the DOM that react-markdown's overrides and streamdown's default components produced is drawn by the folds below.

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

const MAX_NEUTRALISED_LINES = 50
const PARSE_CACHE_SIZE = 64
// What the framework's `isAllowedUrl` accepts: any other scheme is carried out of the parse and back in by `blockedUrls`.
const FRAMEWORK_SCHEMES: ReadonlyArray<string> = ['http:', 'https:', 'mailto:', 'tel:']
const BLOCKED_URL = /^#blocked-url-(\d+)$/
// Private-use marks a neutralised line leaves in the text for what the framework's parser refuses: a task checkbox and `<br>`.
const UNCHECKED_MARK = '\uE000'
const CHECKED_MARK = '\uE001'
const BREAK_MARK = '\uE002'

interface ParsedBody {
  readonly document: Markdown.Document
  // Link destinations the framework would not parse, in the order the placeholders `#blocked-url-<index>` name them.
  readonly blockedUrls: ReadonlyArray<string>
}

// Markdown the framework refuses (raw HTML, task lists, reference links, other URL schemes) is not allowed to take the whole
// message down: the construct on the line it fails on is escaped so the parse can go on. react-markdown rendered the HTML and
// the task checkboxes; here they show as text.
const escapeConstruct = (line: string, message: string): string => {
  if (message.includes('"html"')) {
    return line.replace(/<br\s*\/?>/gi, BREAK_MARK).replace(/<(?=[A-Za-z/!?])/g, '\\<')
  }
  if (message.includes('task list')) {
    return line.replace(
      /^([\s>]*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/,
      (_, lead: string, mark: string) => `${lead}${mark === ' ' ? UNCHECKED_MARK : CHECKED_MARK}`,
    )
  }
  if (message.includes('eference')) {
    return line.replace(/\[([^\][]*)\]\[([^\][]*)\]/g, '\\[$1\\]\\[$2\\]')
  }
  if (message.includes('ootnote')) {
    return line.replace(/\[\^/g, '\\[^')
  }
  return line
}

const neutraliseLine = (line: string, blocked: Array<string>, message: string): string => {
  if (message.includes('URL scheme')) {
    return line.replace(/\]\(<?([a-zA-Z][a-zA-Z0-9+.-]*:)([^)\s>]*)>?/g, (match, scheme: string, rest: string) => {
      if (FRAMEWORK_SCHEMES.includes(scheme.toLowerCase())) {
        return match
      }
      blocked.push(`${scheme}${rest}`)
      return `](#blocked-url-${blocked.length - 1}`
    })
  }
  // A link reference definition draws nothing in react-markdown.
  if (message.includes('"definition"')) {
    return ''
  }
  const escaped = escapeConstruct(line, message)
  return escaped === line ? line.replace(/(?<!\\)[<[]/g, '\\$&') : escaped
}

const plainTextDocument = (body: string): Markdown.Document => ({
  blocks: [{ _tag: 'Paragraph', content: [{ _tag: 'Text', value: body }] }],
})

const parseUncached = (body: string): ParsedBody => {
  const blockedUrls: Array<string> = []
  const lines = body.split('\n')
  for (let attempt = 0; attempt <= MAX_NEUTRALISED_LINES; attempt++) {
    try {
      return { document: MarkdownParser.parseMarkdown(lines.join('\n')), blockedUrls }
    } catch (error) {
      if (!(error instanceof MarkdownParser.ParseError)) {
        throw error
      }
      const index = Math.min(Math.max(error.line, 1), lines.length) - 1
      const line = lines[index] ?? ''
      const neutralised = neutraliseLine(line, blockedUrls, error.message)
      if (neutralised === line) {
        break
      }
      lines[index] = neutralised
    }
  }
  return { document: plainTextDocument(body), blockedUrls: [] }
}

const parseCache = new Map<string, ParsedBody>()

const parseBody = (body: string): ParsedBody => {
  const cached = parseCache.get(body)
  if (cached !== undefined) {
    return cached
  }
  const parsed = parseUncached(body)
  if (parseCache.size >= PARSE_CACHE_SIZE) {
    const oldest = parseCache.keys().next().value
    if (oldest !== undefined) {
      parseCache.delete(oldest)
    }
  }
  parseCache.set(body, parsed)
  return parsed
}

// ---------------------------------------------------------------------------
// Source lines (the comment-anchored render only)
// ---------------------------------------------------------------------------

// react-markdown gave every node its line range; the framework's document has none, so each block is found by parsing
// growing prefixes of its source until the block count grows.
interface Located {
  readonly start: number
  readonly end: number
  readonly inner?: ReadonlyArray<Located> | undefined
}

const isBlank = (line: string | undefined) => line === undefined || line.trim() === ''

const blocksOf = (lines: ReadonlyArray<string>) => parseUncached(lines.join('\n')).document.blocks

const blockStarts = (lines: ReadonlyArray<string>, count: number): Array<number> => {
  const starts: Array<number> = []
  for (let n = 1; n <= lines.length && starts.length < count; n++) {
    if (isBlank(lines[n - 1])) {
      continue
    }
    const found = blocksOf(lines.slice(0, n)).length
    while (starts.length < Math.min(found, count)) {
      starts.push(n)
    }
  }
  while (starts.length < count) {
    starts.push(starts[starts.length - 1] ?? 1)
  }
  return starts
}

const rangesOf = (starts: ReadonlyArray<number>, lines: ReadonlyArray<string>) =>
  starts.map((start, index) => {
    let end = (starts[index + 1] ?? lines.length + 1) - 1
    while (end > start && isBlank(lines[end - 1])) {
      end--
    }
    return { start, end }
  })

const dedentItem = (lines: ReadonlyArray<string>): Array<string> => {
  const marker = /^\s*(?:[-*+]|\d{1,9}[.)])[ \t]{1,4}/.exec(lines[0] ?? '')
  const indent = marker === null ? 0 : marker[0].length
  return lines.map((line, index) =>
    index === 0 ? line.slice(indent) : line.replace(new RegExp(`^[ \\t]{0,${indent}}`), ''),
  )
}

const dedentQuote = (lines: ReadonlyArray<string>): Array<string> => lines.map((line) => line.replace(/^ {0,3}> ?/, ''))

const locateBlocks = (
  lines: ReadonlyArray<string>,
  firstLine: number,
  blocks: ReadonlyArray<Markdown.Block>,
): Array<Located> => {
  const ranges = rangesOf(blockStarts(lines, blocks.length), lines)
  return blocks.map((block, index) => {
    const range = ranges[index] ?? { start: 1, end: lines.length }
    const own = lines.slice(range.start - 1, range.end)
    const absolute = { start: firstLine + range.start - 1, end: firstLine + range.end - 1 }
    if (block._tag === 'Blockquote') {
      const inner = dedentQuote(own)
      return { ...absolute, inner: locateBlocks(inner, absolute.start, blocksOf(inner)) }
    }
    if (block._tag === 'List') {
      const itemRanges = rangesOf(listItemStarts(own, block.items.length), own)
      const items = block.items.map((item, itemIndex): Located => {
        const itemRange = itemRanges[itemIndex] ?? { start: 1, end: own.length }
        const itemStart = absolute.start + itemRange.start - 1
        const itemLines = dedentItem(own.slice(itemRange.start - 1, itemRange.end))
        const itemBlocks = blocksOf(itemLines)
        const inner =
          itemBlocks.length === item.blocks.length ? locateBlocks(itemLines, itemStart, itemBlocks) : undefined
        return { start: itemStart, end: itemStart + itemLines.length - 1, inner }
      })
      return { ...absolute, inner: items }
    }
    return absolute
  })
}

const listItemStarts = (lines: ReadonlyArray<string>, count: number): Array<number> => {
  const starts: Array<number> = []
  for (let n = 1; n <= lines.length && starts.length < count; n++) {
    if (isBlank(lines[n - 1])) {
      continue
    }
    const first = blocksOf(lines.slice(0, n))[0]
    const found = first?._tag === 'List' ? first.items.length : starts.length
    while (starts.length < Math.min(found, count)) {
      starts.push(n)
    }
  }
  while (starts.length < count) {
    starts.push(starts[starts.length - 1] ?? 1)
  }
  return starts
}

// ---------------------------------------------------------------------------
// Copying code
// ---------------------------------------------------------------------------

const RESET_COPIED_DELAY = '2 seconds'

const CodeCopyButtonMessage = UiSchema.TaggedEnum({
  ClickedCopy: {},
  SucceededCopyCode: {},
  FailedCopyCode: {},
  ElapsedCopiedDelay: {},
})

const CopyCode = Command.make('ui/CopyMarkdownCode', { args: { code: Schema.String } }, ({ code }) =>
  Effect.tryPromise(() => copyTextToClipboard(code)).pipe(
    Effect.tapError((error) => Effect.logError(error)),
    Effect.match({
      onSuccess: () => CodeCopyButtonMessage.SucceededCopyCode(),
      onFailure: () => CodeCopyButtonMessage.FailedCopyCode(),
    }),
  ),
)

// Copy button with its own state, so a copy does not draw the document again.
// Draw it as `CodeCopyButton(h, { key, props: { code } })`. The click does not stop propagation (the kit's handlers cannot).
export const CodeCopyButton = Html.component({
  name: 'MarkdownCodeCopyButton',
  props: Schema.Struct({ code: Schema.String }),
  model: Schema.Struct({ copied: Schema.Boolean }),
  message: CodeCopyButtonMessage,
}).make({
  init: () => ({ copied: false }),
  update: {
    ClickedCopy: ($) => $.run(CopyCode.make({ code: $.props.code })),
    SucceededCopyCode: ($) => $.evolve({ copied: true }),
    FailedCopyCode: ($) => $.model,
    ElapsedCopiedDelay: ($) => $.evolve({ copied: false }),
  },
  subscriptions: ($) =>
    $.model.copied
      ? [
          Subscription.make(
            'resetCopied',
            Stream.fromEffect(
              Effect.sleep(RESET_COPIED_DELAY).pipe(Effect.as(CodeCopyButtonMessage.ElapsedCopiedDelay())),
            ),
          ),
        ]
      : [],
  view: (h, model) =>
    Button(h, {
      variant: 'ghost',
      size: 'icon',
      class:
        'absolute top-2 right-1 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10 touch:opacity-100 md:touch:opacity-0 md:touch:group-hover:opacity-100 bg-transparent hover:bg-transparent',
    })
      .attrs({ 'aria-label': 'Copy code', title: 'Copy code' })
      .on('click', () => CodeCopyButtonMessage.ClickedCopy())
      .children(
        model.copied
          ? Icon(h, 'Check', Check, { class: 'h-3 w-3 text-success' })
          : Icon(h, 'Copy', Copy, { class: 'h-3 w-3' }),
      ),
})

// ---------------------------------------------------------------------------
// Streamdown's highlighted code block
// ---------------------------------------------------------------------------

interface HighlightToken {
  readonly content: string
  readonly color?: string | undefined
  readonly bgColor?: string | undefined
  readonly htmlStyle?: Readonly<Record<string, string>> | undefined
  readonly htmlAttrs?: Readonly<Record<string, string>> | undefined
}

// The part of shiki's tokens result the code block body reads.
interface HighlightResult {
  readonly bg?: string | undefined
  readonly fg?: string | undefined
  readonly rootStyle?: string | false | undefined
  readonly tokens: ReadonlyArray<ReadonlyArray<HighlightToken>>
}

const trimTrailingNewlines = (code: string) => code.replace(/\n+$/, '')

// What streamdown shows until the highlighter answers: the lines as plain tokens.
const plainHighlight = (code: string): HighlightResult => ({
  bg: 'transparent',
  fg: 'inherit',
  tokens: code.split('\n').map((line) => [{ content: line, color: 'inherit', bgColor: 'transparent', htmlStyle: {} }]),
})

const camelCaseProperty = (name: string) =>
  name.startsWith('--') ? name : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

// SAFETY: the names are made camelCase properties or `--custom` ones, which `style` takes.
const toStyle = (entries: ReadonlyArray<readonly [string, string]>) =>
  Object.fromEntries(entries.map(([name, value]) => [camelCaseProperty(name), value])) as Html.Style

const parseRootStyle = (rootStyle: string): Array<readonly [string, string]> =>
  rootStyle.split(';').flatMap((declaration) => {
    const colon = declaration.indexOf(':')
    if (colon <= 0) {
      return []
    }
    const name = declaration.slice(0, colon).trim()
    const value = declaration.slice(colon + 1).trim()
    return name !== '' && value !== '' ? [[name, value] as const] : []
  })

const MarkdownCodeBlockMessage = UiSchema.TaggedEnum({
  Highlighted: { result: opaque<HighlightResult>() },
})

// streamdown's `CodeBlock` with the app's overrides: container, header, and the highlighted body. `controls.code` is off, so
// there are no actions. The highlighter is @streamdown/code's own, which keeps one shiki instance and one result cache.
// Draw it as `MarkdownCodeBlock(h, { key, props: { code, language, shikiTheme } })`.
const MarkdownCodeBlock = Html.component({
  name: 'MarkdownCodeBlock',
  props: Schema.Struct({ code: Schema.String, language: Schema.String, shikiTheme: Schema.String }),
  model: Schema.Struct({ result: Schema.UndefinedOr(opaque<HighlightResult>()) }),
  message: MarkdownCodeBlockMessage,
}).make({
  init: () => ({ result: undefined }),
  update: {
    Highlighted: ($, { result }) => $.evolve({ result }),
  },
  subscriptions: ($) => [
    Subscription.make(
      'highlight',
      [trimTrailingNewlines($.props.code), $.props.language, $.props.shikiTheme],
      ([code, language, shikiTheme]) =>
        Stream.callback<ReturnType<typeof MarkdownCodeBlockMessage.Highlighted>>((queue) =>
          Effect.sync(() => {
            // SAFETY: shikiTheme is one of shiki's bundled theme names, which the plugin's `themes` option takes.
            const themes = [shikiTheme, shikiTheme] as Parameters<typeof createCodePlugin>[0] extends {
              themes?: infer T
            }
              ? T
              : never
            const plugin = createCodePlugin({ themes })
            const offer = (result: HighlightResult) =>
              Queue.offerUnsafe(queue, MarkdownCodeBlockMessage.Highlighted({ result }))
            // SAFETY: the plugin takes shiki's language ids and falls back to plain text for any other string.
            const language_ = language as Parameters<typeof plugin.highlight>[0]['language']
            const ready = plugin.highlight({ code, language: language_, themes }, offer)
            if (ready) {
              offer(ready)
            }
          }),
        ),
    ),
  ],
  view: (h, model) => {
    const { code, language } = h.props
    // The class the fence's `code` element had: it goes on the body and the `pre` too.
    const languageClass = language === '' ? undefined : `language-${language}`
    const result = model.result ?? plainHighlight(trimTrailingNewlines(code))
    const lines = result.tokens
    const preEntries: Array<readonly [string, string]> = []
    if (result.bg) {
      preEntries.push(['--sdm-bg', result.bg])
    }
    if (result.fg) {
      preEntries.push(['--sdm-fg', result.fg])
    }
    if (result.rootStyle) {
      preEntries.push(...parseRootStyle(result.rootStyle))
    }
    const preStyle = toStyle(preEntries)
    return h.div
      .class('my-4 flex w-full flex-col gap-2 rounded-xl border border-border bg-sidebar p-2')
      .attrs({ 'data-language': language, 'data-streamdown': 'code-block' })
      .style({ contentVisibility: 'auto', containIntrinsicSize: 'auto 200px' })
      .children(
        h.div
          .class('flex h-8 items-center text-muted-foreground text-xs')
          .attrs({ 'data-language': language, 'data-streamdown': 'code-block-header' })
          .children(h.span.class('ml-1 font-mono lowercase').children(language)),
        h.div
          .class(cn(languageClass, 'overflow-x-auto rounded-md border border-border bg-background p-4 text-sm'))
          .attrs({ 'data-language': language, 'data-streamdown': 'code-block-body' })
          .children(
            h.pre
              .class(cn(languageClass, 'bg-[var(--sdm-bg,inherit] dark:bg-[var(--shiki-dark-bg,var(--sdm-bg,inherit)]'))
              .style(preStyle)
              .children(
                h.code.children(
                  lines.map((line, lineIndex) =>
                    h.span.key(String(lineIndex)).children(
                      line.length === 0 || (line.length === 1 && line[0]?.content === '')
                        ? '\n'
                        : line.map((token, tokenIndex) => {
                            const styles: Array<readonly [string, string]> = []
                            let hasBackground = token.bgColor !== undefined && token.bgColor !== ''
                            if (token.color) {
                              styles.push(['--sdm-c', token.color])
                            }
                            if (token.bgColor) {
                              styles.push(['--sdm-tbg', token.bgColor])
                            }
                            for (const [name, value] of Object.entries(token.htmlStyle ?? {})) {
                              if (name === 'color') {
                                styles.push(['--sdm-c', value])
                              } else if (name === 'background-color') {
                                styles.push(['--sdm-tbg', value])
                                hasBackground = true
                              } else {
                                styles.push([name, value])
                              }
                            }
                            return (
                              hasBackground
                                ? h.span.class(
                                    'text-[var(--sdm-c,inherit)] dark:text-[var(--shiki-dark,var(--sdm-c,inherit))] bg-[var(--sdm-tbg)] dark:bg-[var(--shiki-dark-bg,var(--sdm-tbg))]',
                                  )
                                : h.span.class(
                                    'text-[var(--sdm-c,inherit)] dark:text-[var(--shiki-dark,var(--sdm-c,inherit))]',
                                  )
                            )
                              .key(String(tokenIndex))
                              .style(toStyle(styles))
                              .attrs(token.htmlAttrs ?? {})
                              .children(token.content)
                          }),
                    ),
                  ),
                ),
              ),
          ),
      )
  },
})

// ---------------------------------------------------------------------------
// Mermaid fences
// ---------------------------------------------------------------------------

// The lazy diagram of the React file's `LazyMermaidDiagram`: the chunk loads when the first diagram is drawn.
const LazyMermaidDiagram = Component.lazy('MarkdownMermaidDiagram', () =>
  import('./mermaid-diagram.ui').then((module) => module.MermaidDiagram),
)

// ---------------------------------------------------------------------------
// The fold over the parsed document
// ---------------------------------------------------------------------------

type CommentAuthors = ReadonlyArray<CommentedLineAuthor>
type CommentedLines = ReadonlyMap<number, CommentAuthors>

export const MarkdownRendererProps = Schema.Struct({
  content: Schema.String,
  variant: Schema.optional(Schema.Literals(['terminal', 'pretty'])),
  preserveSingleLineBreaks: Schema.optional(Schema.Boolean),
  // Line numbers of `content` that have comments, with their authors. Setting it draws the comment-anchored render.
  commentedLines: Schema.optional(opaque<CommentedLines>()),
  // React's `onLineClick !== undefined`: the commented lines are clickable and `ClickedLine` is sent.
  lineClickable: Schema.optional(Schema.Boolean),
})

export const MarkdownRendererEvents = UiSchema.TaggedEnum({
  ClickedLine: { lineNumber: Schema.Number },
})

const MarkdownRendererMessage = UiSchema.TaggedEnum({
  ChangedTheme: { shikiTheme: Schema.String },
  ClickedCommentedLine: { lineNumber: Schema.Number },
})

type Msg = Schema.Schema.Type<typeof MarkdownRendererMessage>
type H = Html.H<Msg>
type Content = View.Content<Msg, never>

interface Context {
  readonly h: H
  readonly legacy: boolean
  readonly pretty: boolean
  readonly preserveBreaks: boolean
  readonly shikiTheme: string
  readonly blockedUrls: ReadonlyArray<string>
  readonly lineOffset: number
  readonly commentedLines: CommentedLines | undefined
  readonly lineClickable: boolean
  // Counts the code blocks drawn so far: the keys of their child components.
  codeBlocks: number
  commentedBlocks: number
}

const LINK_CLASS = 'text-accent underline hover:text-accent/80 transition-colors'

const SANITIZED_HREF_SCHEMES: ReadonlyArray<string> = ['http', 'https', 'mailto', 'xmpp', 'irc', 'ircs', 'tel', 'tauri']
const SANITIZED_SRC_SCHEMES: ReadonlyArray<string> = ['http', 'https']
const BLOCKED_HARDEN_SCHEMES: ReadonlyArray<string> = ['javascript:', 'data:', 'file:', 'vbscript:']

// rehype-sanitize: an absolute URL whose scheme is not on the list loses the attribute.
const survivesSanitize = (url: string, isImage: boolean): boolean => {
  const end = url.search(/[:/?#]/)
  if (end === -1 || url[end] !== ':') {
    return true
  }
  return (isImage ? SANITIZED_SRC_SCHEMES : SANITIZED_HREF_SCHEMES).includes(url.slice(0, end).toLowerCase())
}

const isPathRelative = (url: string) => url.startsWith('/') || url.startsWith('./') || url.startsWith('../')

const parseHardenUrl = (url: string): URL | undefined => {
  if (URL.canParse(url)) {
    return new URL(url)
  }
  return isPathRelative(url) && URL.canParse(url, 'http://example.com') ? new URL(url, 'http://example.com') : undefined
}

// rehype-harden with the wildcard prefixes, every protocol and data images allowed: `null` is a blocked URL.
export const hardenUrl = (url: string | undefined, isImage: boolean): string | null => {
  if (url === undefined || url === '') {
    return null
  }
  if (
    !isImage &&
    url.startsWith('#') &&
    URL.canParse(url, 'http://example.com') &&
    new URL(url, 'http://example.com').hash === url
  ) {
    return url
  }
  if (url.startsWith('data:')) {
    return isImage && url.startsWith('data:image/') ? url : null
  }
  if (url.startsWith('blob:')) {
    return URL.canParse(url) && url.length > 5 && url.slice(5) !== 'invalid' ? url : null
  }
  const parsed = parseHardenUrl(url)
  if (parsed === undefined || BLOCKED_HARDEN_SCHEMES.includes(parsed.protocol)) {
    return null
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    return parsed.href
  }
  return isPathRelative(url) ? `${parsed.pathname}${parsed.search}${parsed.hash}` : parsed.href
}

type ResolvedUrl =
  | { readonly kind: 'ok'; readonly url: string | undefined }
  | { readonly kind: 'blocked'; readonly shown: string }

// The URL the way each pipeline rendered it: react-markdown's `urlTransform` alone in the comment-anchored render; in the other,
// sanitize, then harden (which swaps a blocked link or image for a marker), then `urlTransform`.
const resolveUrl = (ctx: Context, url: string, isImage: boolean): ResolvedUrl => {
  const placeholder = BLOCKED_URL.exec(url)
  const original = placeholder === null ? url : (ctx.blockedUrls[Number(placeholder[1])] ?? '')
  if (ctx.legacy) {
    return { kind: 'ok', url: markdownUrlTransform(original) }
  }
  const sanitized = survivesSanitize(original, isImage) ? original : undefined
  const hardened = hardenUrl(sanitized, isImage)
  return hardened === null
    ? { kind: 'blocked', shown: String(sanitized) }
    : { kind: 'ok', url: markdownUrlTransform(hardened) }
}

// remark-breaks: each soft line break in the text is a `<br>`.
const withBreaks = (ctx: Context, value: string): Array<Content | string> =>
  ctx.preserveBreaks
    ? value.split(/\r?\n|\r/).flatMap((part, index) => (index === 0 ? [part] : [ctx.h.br, part]))
    : [value]

const renderInlines = (ctx: Context, nodes: ReadonlyArray<Markdown.Inline>): Array<Content | string> =>
  nodes.flatMap((node) => renderInline(ctx, node))

const renderInline = (ctx: Context, node: Markdown.Inline): Array<Content | string> => {
  const { h } = ctx
  switch (node._tag) {
    case 'Text':
      return node.value.split(/([\uE000-\uE002])/).flatMap((part): Array<Content | string> => {
        switch (part) {
          case UNCHECKED_MARK:
            return [h.input.attrs({ type: 'checkbox' }).disabled(true)]
          case CHECKED_MARK:
            return [h.input.attrs({ type: 'checkbox' }).disabled(true).checked(true)]
          case BREAK_MARK:
            return [h.br]
          default:
            return part === '' ? [] : withBreaks(ctx, part)
        }
      })
    case 'InlineCode':
      return [CommandToken(h).children(node.value)]
    case 'HardBreak':
      return [h.br]
    case 'Emphasis':
      return [h.em.children(renderInlines(ctx, node.content))]
    case 'Strong':
      // streamdown's default `strong` is a span; react-markdown's is a `strong`.
      return [
        ctx.legacy
          ? h.strong.children(renderInlines(ctx, node.content))
          : h.span.class('font-semibold').attr('data-streamdown', 'strong').children(renderInlines(ctx, node.content)),
      ]
    case 'Strikethrough':
      return [h.del.children(renderInlines(ctx, node.content))]
    case 'Link': {
      const resolved = resolveUrl(ctx, node.url, false)
      if (resolved.kind === 'blocked') {
        return [
          h.span
            .class('text-gray-500')
            .attr('title', `Blocked URL: ${resolved.shown}`)
            .children(renderInlines(ctx, node.content), ' [blocked]'),
        ]
      }
      return [
        h.a
          .attr('href', resolved.url)
          .attrs({ target: '_blank', rel: 'noopener noreferrer' })
          .class(LINK_CLASS)
          .children(renderInlines(ctx, node.content)),
      ]
    }
    case 'Image': {
      const resolved = resolveUrl(ctx, node.url, true)
      if (resolved.kind === 'blocked') {
        return [
          h.span
            .class(
              'inline-block bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400 px-3 py-1 rounded text-sm',
            )
            .children(`[Image blocked: ${node.alt === '' ? 'No description' : node.alt}]`),
        ]
      }
      return [
        h.img
          .attr('src', resolved.url)
          .attr('alt', node.alt)
          .attr('title', node.title._tag === 'Some' ? node.title.value : undefined),
      ]
    }
  }
}

const sourceLineOf = (ctx: Context, located: Located | undefined): number | undefined =>
  located === undefined ? undefined : located.start + ctx.lineOffset

// The first commented line within the block's lines, as `findCommentInRange` found it.
const findComment = (
  ctx: Context,
  located: Located | undefined,
): { authors: CommentAuthors; lineNumber: number } | undefined => {
  if (ctx.commentedLines === undefined || located === undefined) {
    return undefined
  }
  for (let line = located.start; line <= located.end; line++) {
    const lineNumber = line + ctx.lineOffset
    const authors = ctx.commentedLines.get(lineNumber)
    if (authors !== undefined) {
      return { authors, lineNumber }
    }
  }
  return undefined
}

const commentedLine = (
  ctx: Context,
  match: { authors: CommentAuthors; lineNumber: number },
  children: ReadonlyArray<Content>,
  options?: { readonly variant?: 'block' | undefined; readonly multiline?: boolean | undefined },
): Content => {
  ctx.commentedBlocks += 1
  return CommentedLine(ctx.h, {
    key: `commented-${ctx.commentedBlocks}`,
    commentAuthors: match.authors,
    onClick: ctx.lineClickable
      ? MarkdownRendererMessage.ClickedCommentedLine({ lineNumber: match.lineNumber })
      : undefined,
    variant: options?.variant,
    multiline: options?.multiline,
    sourceLineNumber: match.lineNumber,
    children,
  })
}

const renderCodeBlock = (ctx: Context, block: Markdown.CodeBlock, located: Located | undefined): Content => {
  const { h } = ctx
  const language = block.language._tag === 'Some' ? block.language.value : ''
  ctx.codeBlocks += 1
  const index = ctx.codeBlocks
  if (language === 'mermaid') {
    // The lazy chunk's fallback is the pulse placeholder; the code carries the newline the hast text had.
    return LazyMermaidDiagram(h, {
      key: `mermaid-${index}`,
      props: { code: `${block.value}\n` },
      fallback: () => h.div.class('animate-pulse bg-muted rounded h-24'),
    })
  }
  if (ctx.legacy) {
    return renderLegacyCodeBlock(ctx, block, language, index, located)
  }
  const body = MarkdownCodeBlock(h, {
    key: `code-${index}`,
    props: { code: block.value, language, shikiTheme: ctx.shikiTheme },
  })
  // The `pre` override leaves a task-artifact fence without the wrapper and its copy button.
  if (language === 'task-artifact') {
    return body
  }
  return h.div
    .class('group relative sd-code-wrap')
    .children(CodeCopyButton(h, { key: `copy-${index}`, props: { code: block.value } }), body)
}


// The languages markdown-renderer.tsx registers on react-syntax-highlighter's PrismLight.
for (const language of [bash, clojure, diff, go, javascript, json, jsx, kotlin, lua, python, rust, swift, tsx, typescript, zig]) {
  refractor.register(language)
}

interface PrismText {
  type: 'text'
  value: string
}
interface PrismSpan {
  type: 'element'
  tagName: 'span'
  properties: { className: string[] }
  children: PrismNode[]
}
type PrismNode = PrismText | PrismSpan
interface PrismSource {
  type?: string
  children?: PrismSource[]
  value?: string
  properties?: { className?: string[] }
}

const prismSpan = (children: PrismNode[], className: string[] = []): PrismSpan => ({
  type: 'element',
  tagName: 'span',
  properties: { className },
  children,
})

// react-syntax-highlighter's `flattenCodeTree`: every text leaf in its own span carrying all the classes above it.
const flattenPrism = (tree: PrismSource[], className: string[] = [], out: PrismSpan[] = []): PrismSpan[] => {
  for (const node of tree) {
    if (node.type === 'text') {
      out.push(prismSpan([{ type: 'text', value: node.value ?? '' }], [...new Set(className)]))
    } else if (node.children) {
      out.push(...flattenPrism(node.children, className.concat(node.properties?.className ?? [])))
    }
  }
  return out
}

// react-syntax-highlighter's `processLines` without line numbers: the rows of the code, one wrapped span per line when `wrapLines`.
const prismRows = (code: string, language: string, wrapLines: boolean): PrismNode[] => {
  let source: PrismSource[] = [{ type: 'text', value: code }]
  try {
    if (language !== '' && language !== 'text') {
      source = [refractor.highlight(code, language) as PrismSource]
    }
  } catch {
    source = [{ type: 'text', value: code }]
  }
  const tree = flattenPrism(source)
  const rows: PrismNode[][] = []
  const line = (children: PrismNode[], className: string[] = []): PrismNode[] =>
    wrapLines || className.length > 0 ? [prismSpan(children, className)] : children
  let lastBreak = -1
  let index = 0
  while (index < tree.length) {
    const node = tree[index]!
    const value = (node.children[0] as PrismText).value
    if (value.includes('\n')) {
      const parts = value.split('\n')
      parts.forEach((text, i) => {
        if (i === 0) {
          rows.push(
            line(tree.slice(lastBreak + 1, index).concat(prismSpan([{ type: 'text', value: `${text}\n` }], node.properties.className))),
          )
        } else if (i === parts.length - 1) {
          const next = tree[index + 1]
          if (next && next.children[0]) {
            tree.splice(index + 1, 0, prismSpan([{ type: 'text', value: text }], node.properties.className))
          } else {
            rows.push(line([{ type: 'text', value: text }], node.properties.className))
          }
        } else {
          rows.push(line([{ type: 'text', value: `${text}\n` }], node.properties.className))
        }
      })
      lastBreak = index
    }
    index++
  }
  if (lastBreak !== tree.length - 1) {
    const rest = tree.slice(lastBreak + 1)
    if (rest.length > 0) {
      rows.push(line(rest))
    }
  }
  return rows.flat()
}

// react-syntax-highlighter's block, with its token spans (the colours come from the `.token` rules): the copy button, the
// `pre` and one `code`, with the lines that have comments grouped in a CommentedLine.
const renderLegacyCodeBlock = (
  ctx: Context,
  block: Markdown.CodeBlock,
  language: string,
  index: number,
  located: Located | undefined,
): Content => {
  const { h } = ctx
  const codeLines = block.value.split('\n')
  const sourceLineStart = located?.start
  const highlighted = new Set<number>()
  if (ctx.commentedLines !== undefined && sourceLineStart !== undefined) {
    for (let i = 1; i <= codeLines.length; i++) {
      if (ctx.commentedLines.has(sourceLineStart + ctx.lineOffset + i)) {
        highlighted.add(i)
      }
    }
  }
  const wrapped = highlighted.size > 0 && sourceLineStart !== undefined && ctx.commentedLines !== undefined
  const prism = prismRows(block.value, language, wrapped)
  const drawNode = (node: PrismNode, key: string): Content | string => {
    if (node.type === 'text') {
      return node.value
    }
    const classes = wrapped ? node.properties.className.filter(Boolean).join(' ') : node.properties.className.join(' ')
    const span = h.span.key(key)
    return (classes === '' && wrapped ? span : span.attr('class', classes)).children(
      node.children.map((child, i) => drawNode(child, `${key}-${i}`)),
    )
  }
  const lineSpan = (lineIndex: number): Content | string => drawNode(prism[lineIndex]!, `code-line-${lineIndex}`)

  let rows: ReadonlyArray<Content | string> = prism.map((node, i) => drawNode(node, `code-segment-${i}`))
  if (wrapped && sourceLineStart !== undefined && ctx.commentedLines !== undefined) {
    const grouped: Array<Content | string> = []
    let i = 0
    while (i < prism.length) {
      if (highlighted.has(i + 1)) {
        const groupStart = i
        const group: Array<Content | string> = []
        while (i < prism.length && highlighted.has(i + 1)) {
          group.push(lineSpan(i))
          i++
        }
        const sourceLineNumber = sourceLineStart + ctx.lineOffset + groupStart + 1
        const authors = ctx.commentedLines.get(sourceLineNumber)
        if (authors === undefined) {
          grouped.push(...group)
        } else {
          grouped.push(
            commentedLine(
              ctx,
              { authors, lineNumber: sourceLineNumber },
              [h.div.class('flex flex-col').children(group)],
              {
                multiline: group.length > 1,
              },
            ),
          )
        }
      } else {
        grouped.push(lineSpan(i))
        i++
      }
    }
    rows = grouped
  }

  return h.pre
    .class('prismjs rsh-code-block text-sm grid min-w-[250px]')
    .forward((pre) =>
      h.div
        .class('relative group overflow-hidden')
        .style({ marginTop: '1.25em', marginBottom: '1.25em' })
        .children(
          CodeCopyButton(h, { key: `copy-${index}`, props: { code: block.value } }),
          pre.style({ marginTop: '0', marginBottom: '0' }),
        ),
    )
    .children(h.code.style({ whiteSpace: 'pre' }).children(rows))
}

const startsWithCheckbox = (block: Markdown.Block | undefined) => {
  const first = block?._tag === 'Paragraph' ? block.content[0] : undefined
  return first?._tag === 'Text' && (first.value.startsWith(UNCHECKED_MARK) || first.value.startsWith(CHECKED_MARK))
}

// A tight list's items hold their text straight in the `li`; a loose item (more than one paragraph) keeps its `p`s.
const unwrapsParagraphs = (blocks: ReadonlyArray<Markdown.Block>) =>
  blocks.filter((block) => block._tag === 'Paragraph').length <= 1

const renderBlocks = (
  ctx: Context,
  blocks: ReadonlyArray<Markdown.Block>,
  located: ReadonlyArray<Located> | undefined,
  options?: { readonly unwrapParagraphs?: boolean | undefined },
): Array<Content | string> =>
  blocks.flatMap((block, index): Array<Content | string> => {
    const where = located?.[index]
    const rendered = renderBlock(ctx, block, where, options?.unwrapParagraphs === true)
    // react-markdown's hast has a newline text node between block siblings, which `pre-wrap` shows in the comment-anchored render.
    return ctx.legacy && index > 0 ? ['\n', ...rendered] : rendered
  })

const renderBlock = (
  ctx: Context,
  block: Markdown.Block,
  located: Located | undefined,
  unwrapParagraph: boolean,
): Array<Content | string> => {
  const { h } = ctx
  switch (block._tag) {
    case 'Heading': {
      const prefix = ctx.pretty ? '' : `${'#'.repeat(block.level)} `
      const heading = h[`h${block.level}`]
      const line = sourceLineOf(ctx, located)
      const element = heading
        .attr('data-source-line', ctx.legacy && line !== undefined ? String(line) : undefined)
        .children(prefix === '' ? [] : [prefix], renderInlines(ctx, block.content))
      const match = ctx.legacy ? findComment(ctx, located) : undefined
      return [match === undefined ? element : commentedLine(ctx, match, [element])]
    }
    case 'Paragraph': {
      if (unwrapParagraph) {
        return renderInlines(ctx, block.content)
      }
      if (!ctx.legacy) {
        return [h.p.children(renderInlines(ctx, block.content))]
      }
      const line = sourceLineOf(ctx, located)
      const element = h.p
        .style({ display: 'block' })
        .attr('data-source-line', line === undefined ? undefined : String(line))
        .children(renderInlines(ctx, block.content))
      const match = findComment(ctx, located)
      return [match === undefined ? element : commentedLine(ctx, match, [element], { variant: 'block' })]
    }
    case 'CodeBlock':
      return [renderCodeBlock(ctx, block, located)]
    case 'List': {
      const items = block.items.map((item, index): Content => {
        const itemLocated = located?.inner?.[index]
        const line = sourceLineOf(ctx, itemLocated)
        return h.li
          .attr('data-source-line', ctx.legacy && line !== undefined ? String(line) : undefined)
          .children(
            renderBlocks(ctx, item.blocks, itemLocated?.inner, { unwrapParagraphs: unwrapsParagraphs(item.blocks) }),
          )
      })
      const isTaskList = block.items.some((item) => startsWithCheckbox(item.blocks[0]))
      if (block.isOrdered) {
        const start =
          block.startNumber._tag === 'Some' && block.startNumber.value !== 1
            ? String(block.startNumber.value)
            : undefined
        const ol = h.ol.attr('start', start)
        return [
          ctx.legacy
            ? (isTaskList ? ol.class('contains-task-list') : ol).children(items)
            : ol
                .class(cn('list-inside list-decimal whitespace-normal [li_&]:pl-6', isTaskList && 'contains-task-list'))
                .attr('data-streamdown', 'ordered-list')
                .children(items),
        ]
      }
      return [
        ctx.legacy
          ? (isTaskList ? h.ul.class('contains-task-list') : h.ul).children(items)
          : h.ul
              .class(cn('list-inside list-disc whitespace-normal [li_&]:pl-6', isTaskList && 'contains-task-list'))
              .attr('data-streamdown', 'unordered-list')
              .children(items),
      ]
    }
    case 'Blockquote': {
      const content = renderBlocks(ctx, block.blocks, located?.inner)
      return [
        ctx.legacy
          ? h.blockquote.children(content)
          : h.blockquote
              .class('my-4 border-muted-foreground/30 border-l-4 pl-4 text-muted-foreground italic')
              .attr('data-streamdown', 'blockquote')
              .children(content),
      ]
    }
    case 'ThematicBreak':
      return [ctx.legacy ? h.hr : h.hr.class('my-6 border-border').attr('data-streamdown', 'horizontal-rule')]
    case 'Table': {
      const align = (alignment: Markdown.Alignment) => (alignment === 'None' ? undefined : alignment.toLowerCase())
      const row = (cells: ReadonlyArray<Markdown.TableCell>, header: boolean): Content =>
        h.tr.children(
          cells.map((cell, column) =>
            (header ? h.th : h.td)
              .attr('align', ctx.legacy ? align(block.alignments[column] ?? 'None') : undefined)
              .children(renderInlines(ctx, cell.content)),
          ),
        )
      return [
        h.table.children(
          h.thead.children(row(block.headerRow.cells, true)),
          h.tbody.children(block.bodyRows.map((bodyRow) => row(bodyRow.cells, false))),
        ),
      ]
    }
    case 'Island':
      return []
  }
}

// The frontmatter's own block (the key/value list above the body), not the editor's collapsible one.
const renderFrontmatterValue = (h: H, value: unknown): Content => {
  if (Array.isArray(value)) {
    return h.span
      .class('flex flex-wrap gap-1')
      .children(
        value.map((item, index) =>
          h.span.key(String(index)).class('text-xs border border-border px-1.5 py-0.5 rounded').children(String(item)),
        ),
      )
  }
  if (typeof value === 'object' && value !== null) {
    return h.span.class('font-mono text-xs text-muted-foreground').children(JSON.stringify(value))
  }
  return h.span.class('text-foreground').children(String(value))
}

const renderFrontmatter = (h: H, data: Record<string, unknown>): Content =>
  h.div
    .class('mb-8 space-y-2 border-b border-border font-mono')
    .style({ paddingBottom: '1rem' })
    .children(
      Object.entries(data).map(([key, value]) =>
        h.div
          .key(key)
          .class('flex gap-2 text-sm items-baseline')
          .children(
            h.span.class('text-muted-foreground shrink-0').children(`${key}:`),
            renderFrontmatterValue(h, value),
          ),
      ),
    )

const initialShikiTheme = () => themeToShikiInput(hasBridge(ThemeBridge) ? readBridge(ThemeBridge)?.theme : undefined)

// Draw it as `MarkdownRenderer(h, { props: { content, variant, preserveSingleLineBreaks, commentedLines, lineClickable }, onEmit })`.
// `commentedLines` or `lineClickable` selects the comment-anchored render (react-markdown in React, with source line numbers).
// Differences from React: raw HTML, task lists and reference links in `content` show as text, and the comment-anchored code
// blocks have no token colours.
export const MarkdownRenderer = Html.component({
  name: 'MarkdownRenderer',
  props: MarkdownRendererProps,
  model: Schema.Struct({ shikiTheme: Schema.String }),
  message: MarkdownRendererMessage,
  events: MarkdownRendererEvents,
}).make({
  init: () => ({ shikiTheme: initialShikiTheme() }),
  update: {
    ChangedTheme: ($, { shikiTheme }) => $.evolve({ shikiTheme }),
    ClickedCommentedLine: ($, { lineNumber }) => $.emit(MarkdownRendererEvents.ClickedLine({ lineNumber })),
  },
  subscriptions: () =>
    hasBridge(ThemeBridge)
      ? [
          Subscription.make(
            'theme',
            bridgeStream(ThemeBridge).pipe(
              Stream.map((context) =>
                MarkdownRendererMessage.ChangedTheme({ shikiTheme: themeToShikiInput(context?.theme) }),
              ),
            ),
          ),
        ]
      : [],
  view: (h, model) => {
    const {
      content,
      variant = 'terminal',
      preserveSingleLineBreaks = false,
      commentedLines,
      lineClickable = false,
    } = h.props
    const { data: frontmatter, body } = parseFrontmatter(content)
    const hasFrontmatter = Object.keys(frontmatter).length > 0
    // Comment anchoring needs source-global line positions from a single-pass parse; the other render parses per block.
    const legacy = commentedLines !== undefined || lineClickable
    const { document, blockedUrls } = parseBody(body)

    // The parse is of `body`; the keys of `commentedLines` are lines of `content`.
    const lineOffset = hasFrontmatter ? (content.slice(0, content.length - body.length).match(/\n/g) ?? []).length : 0
    const located = legacy ? locateBlocks(body.split('\n'), 1, document.blocks) : undefined
    const ctx: Context = {
      h,
      legacy,
      pretty: variant === 'pretty',
      preserveBreaks: preserveSingleLineBreaks,
      shikiTheme: model.shikiTheme,
      blockedUrls,
      lineOffset,
      commentedLines,
      lineClickable,
      codeBlocks: 0,
      commentedBlocks: 0,
    }
    const blocks = renderBlocks(ctx, document.blocks, located)

    return h.div
      .class(variant === 'pretty' ? 'prose-pretty pb-4' : 'prose-terminal pb-4')
      .children(
        hasFrontmatter && renderFrontmatter(h, frontmatter),
        legacy
          ? blocks
          : h.div.class('space-y-4 whitespace-normal [&>*:first-child]:mt-0 [&>*:last-child]:mb-0').children(blocks),
      )
  },
})
