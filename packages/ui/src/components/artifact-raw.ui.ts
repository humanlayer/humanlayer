import { Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect } from 'effect'

import { cn } from '../lib/utils'
import { CommentedLine, type CommentedLineAuthor } from './commented-line.ui'

// The React ref callback on the active `<mark>`: it scrolled the match into view when the element attached.
const ScrollActiveMatchIntoView = Mount.make('ScrollActiveMatchIntoView', {}, (node: HTMLElement) =>
  Effect.sync(() => node.scrollIntoView({ behavior: 'auto', block: 'nearest' })).pipe(Effect.as(Component.noop)),
)

const ACTIVE_MATCH_CLASS =
  'bg-[var(--terminal-warning)]/60 outline outline-1 outline-[var(--terminal-warning)] rounded-sm'
const MATCH_CLASS = 'bg-[var(--terminal-warning)]/20 rounded-sm'

// A line with every match of the query in a `<mark>`; the active one gets its own key so it is a fresh element, which scrolls, each time it becomes active.
const renderLineContent = <Msg>(
  h: Html.H<Msg>,
  line: string,
  searchQuery: string | undefined,
  isCurrentLine: boolean,
  currentOccurrence: number | undefined,
): ReadonlyArray<View.Content<Msg> | string> => {
  if (!searchQuery) {
    return [line]
  }
  const lower = line.toLowerCase()
  const queryLower = searchQuery.toLowerCase()
  if (lower.indexOf(queryLower) === -1) {
    return [line]
  }

  const segments: Array<View.Content<Msg> | string> = []
  let cursor = 0
  let occurrence = 0
  while (cursor <= lower.length) {
    const idx = lower.indexOf(queryLower, cursor)
    if (idx === -1) {
      segments.push(line.slice(cursor))
      break
    }
    if (idx > cursor) {
      segments.push(line.slice(cursor, idx))
    }
    const isActive = isCurrentLine && occurrence === currentOccurrence
    const mark = h.mark
      .key(isActive ? `m-${idx}-active` : `m-${idx}`)
      .attrs({ 'data-search-match': '', 'data-search-active': isActive ? 'true' : undefined })
      .class(isActive ? ACTIVE_MATCH_CLASS : MATCH_CLASS)
      .children(line.slice(idx, idx + searchQuery.length))
    segments.push(isActive ? mark.onMount(ScrollActiveMatchIntoView()) : mark)
    cursor = idx + Math.max(1, searchQuery.length)
    occurrence++
  }
  return segments
}

// `ArtifactRaw(h, { content, fileName?, class?, commentedLines?, showCommentBadges?, searchQuery?, searchCurrentMatch?, onLineClick?: (lineNumber) => msg })`.
export const ArtifactRaw = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly content: string
    readonly fileName?: string | undefined
    readonly class?: string | undefined
    readonly commentedLines?: ReadonlyMap<number, ReadonlyArray<CommentedLineAuthor>> | undefined
    /** Disable the legacy line-comment treatment while retaining source search. */
    readonly showCommentBadges?: boolean | undefined
    /** Current search query for multi-match highlighting */
    readonly searchQuery?: string | undefined
    /** The currently-active match (line + 0-based occurrence within line); rendered with outline + scrolled into view */
    readonly searchCurrentMatch?: { readonly line: number; readonly occurrence: number; readonly charIndex: number } | null | undefined
    readonly onLineClick?: ((lineNumber: number) => Msg) | undefined
  },
) => {
  const { content, fileName, searchQuery, searchCurrentMatch, onLineClick } = input
  const lines = content.split('\n')
  const visibleCommentedLines = (input.showCommentBadges ?? true) ? input.commentedLines : undefined

  const renderLine = (line: string, index: number) => {
    const lineNumber = index + 1
    const authors = visibleCommentedLines?.get(lineNumber)
    const lineBreak = index < lines.length - 1 ? '\n' : null
    const isCurrentLine = searchCurrentMatch?.line === lineNumber
    const rendered = renderLineContent(
      h,
      line,
      searchQuery,
      isCurrentLine,
      isCurrentLine ? searchCurrentMatch?.occurrence : undefined,
    )
    if (authors) {
      const prevHasComment = index > 0 && visibleCommentedLines?.has(lineNumber - 1)
      return CommentedLine(h, {
        key: `line-${lineNumber}`,
        commentAuthors: authors,
        onClick: onLineClick ? onLineClick(lineNumber) : undefined,
        sourceLineNumber: lineNumber,
        variant: searchQuery ? 'block' : undefined,
        showBadge: !prevHasComment,
        children: [...rendered, lineBreak],
      }).key(String(lineNumber))
    }
    return h.span.key(String(lineNumber)).children([...rendered, lineBreak])
  }

  return h.div.class(cn('font-mono text-sm', input.class)).children(
    fileName
      ? h.div
          .class('px-4 py-2 border-b border-border text-muted-foreground text-xs uppercase tracking-wider')
          .children(fileName)
      : null,
    h.pre
      .class('p-4 bg-terminal-bg text-terminal-fg overflow-auto whitespace-pre-wrap break-words')
      // With no comments and no search query, the whole content is one text node.
      .children((!visibleCommentedLines || visibleCommentedLines.size === 0) && !searchQuery ? content : lines.map(renderLine)),
  )
}
