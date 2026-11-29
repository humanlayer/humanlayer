import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import { getInitials } from '../lib/comment-utils'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from './avatar.ui'

export interface CommentedLineAuthor {
  readonly userId: string
  readonly displayName?: string | undefined
  readonly avatarUrl?: string | undefined
}

const BLOCK_CLASS =
  'group border-l-2 border-[var(--terminal-warning)] pl-2 relative cursor-pointer transition-colors hover:bg-[var(--terminal-warning)]/5'
const LINE_CLASS =
  'group bg-[var(--terminal-warning)]/10 hover:bg-[var(--terminal-warning)]/20 cursor-pointer transition-colors relative'

const LINE_PADDING = { paddingTop: '2px', paddingBottom: '2px', paddingRight: '4px' } as const

// `CommentedLine(h, { key, commentAuthors, onClick: ClickedLine(), children: [...] })`. Each avatar is a child component, so give `key` (the prefix of its keys) whenever two commented lines are drawn in one view.
export const CommentedLine = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly children: C
    readonly commentAuthors: ReadonlyArray<CommentedLineAuthor>
    readonly onClick?: Msg | undefined
    readonly multiline?: boolean | undefined
    /** 'line' (default): full background highlight. 'block': subtle left border for paragraph-level indicators */
    readonly variant?: 'line' | 'block' | undefined
    /** Source line number, rendered as data-source-line for position measurement */
    readonly sourceLineNumber?: number | undefined
    /** Whether to show the avatar badge (default: true). Set to false for continuation lines in a group. */
    readonly showBadge?: boolean | undefined
  },
) => {
  const { commentAuthors, multiline, sourceLineNumber, showBadge = true } = input
  const isBlock = (input.variant ?? 'line') === 'block'
  const prefix = input.key ?? 'commented-line'
  const rootClass = isBlock ? BLOCK_CLASS : `${LINE_CLASS} ${multiline ? '' : 'flex items-center gap-1'}`
  const base = h.div.attr('data-source-line', sourceLineNumber === undefined ? undefined : String(sourceLineNumber)).class(rootClass)
  const styled = isBlock || multiline ? base : base.style(LINE_PADDING)
  const root = input.onClick === undefined ? styled : styled.on('click', input.onClick)

  return root.children(
    h.div.class('flex-1 min-w-0 [&>*]:!mb-0 [&>*]:!mt-0 pr-6').children(input.children),
    showBadge &&
      h.div
        .class(
          `flex items-center [&_img]:!m-0 [&_img]:!h-full [&_img]:!max-w-none [&_img]:!rounded-none ${multiline || isBlock ? 'absolute top-1 right-1' : 'flex-shrink-0'}`,
        )
        .children(
          h.div.class('flex items-center').children(
            commentAuthors.slice(0, 3).map((author, index) =>
              Avatar(h, {
                key: `${prefix}:${author.userId}`,
                props: { src: author.avatarUrl },
                view: (avatar) => {
                  const avatarRoot = AvatarRoot(h, avatar, { class: 'size-4 border border-border' })
                    .attr('title', author.displayName)
                    .children(
                      AvatarImage(h, avatar, {
                        alt: author.displayName ?? author.userId,
                        class: 'absolute inset-0 object-cover',
                      }),
                      AvatarFallback(h, avatar, { class: 'text-[7px]' })?.children(
                        getInitials(author.displayName ?? author.userId),
                      ),
                    )
                  return index > 0 ? avatarRoot.style({ marginLeft: '-6px' }) : avatarRoot
                },
              }),
            ),
          ),
          commentAuthors.length > 3 &&
            Avatar(h, {
              key: `${prefix}:overflow`,
              props: {},
              view: (avatar) =>
                AvatarRoot(h, avatar, { class: 'size-4 border border-border' })
                  .style({ marginLeft: '-6px' })
                  .children(AvatarFallback(h, avatar, { class: 'text-[7px] bg-muted' })?.children(`+${commentAuthors.length - 3}`)),
            }),
        ),
  )
}
