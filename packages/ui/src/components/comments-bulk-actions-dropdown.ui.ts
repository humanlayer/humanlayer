import type { Html } from '@effect/ui/html'
import type { MenuItem } from '@effect/ui-kit/Menu'
import { MessageSquareShare } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { formatAllThreadsForLlm, type MarkdownBlockContext, RESOLVED_COMMENTS_NOTE } from '../lib/comment-utils'
import { Button } from './button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  type DropdownMenuParts,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './dropdown-menu.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from './tooltip.ui'

interface ThreadInput {
  markdownContext?: MarkdownBlockContext | null
  rootComment: {
    id: string
    contentText: string
    isResolved: boolean
    createdByUserId: string
  }
  replies: Array<{
    id: string
    contentText: string
    isResolved: boolean
    createdByUserId: string
  }>
}

export interface CommentsBulkActionsDropdownProps {
  /** Artifact filename for the wrapper tag */
  artifactFilename?: string
  /** Unresolved comment threads to act on */
  threads: ThreadInput[]
  /** User lookup for display names */
  userLookup?: Map<string, { displayName?: string }>
  /** Button size class */
  className?: string
  /** Called to append formatted comments to agent input */
  onAppendToAgentInput?: (text: string) => void
  /** Called to resolve all comments */
  onResolveAll?: () => void
}

type DivElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>

// What the React hook's model carried, without its callbacks: `canSendToAgent` is "onAppendToAgentInput was given", `canResolveAll` is "onResolveAll was given".
export interface CommentsBulkActionsState {
  readonly threadCount: number
  readonly canSendToAgent: boolean
  readonly canResolveAll: boolean
}

export type CommentsBulkAction = 'copy' | 'send' | 'send-and-resolve' | 'resolve-all'

const ACTIONS: ReadonlyArray<CommentsBulkAction> = ['copy', 'send', 'send-and-resolve', 'resolve-all']

export const isCommentsBulkAction = (value: string): value is CommentsBulkAction =>
  ACTIONS.some((action) => action === value)

const EMPTY_VALUE = 'no-unresolved-comments'
const OVERFLOW_VALUE = 'comment-actions'

const countLabel = (count: number) => `Copy ${count} comment${count !== 1 ? 's' : ''} for Agent`

// The owner's `items`, in the order `CommentsBulkActionsMenuItems` draws them.
export const commentsBulkActionItems = (state: CommentsBulkActionsState): ReadonlyArray<MenuItem> => {
  if (state.threadCount === 0) {
    return [{ value: EMPTY_VALUE, label: 'No unresolved comments', disabled: true }]
  }
  const send = state.canSendToAgent
    ? [
        { value: 'send', label: 'Send all comments to agent' },
        { value: 'send-and-resolve', label: 'Send all comments to agent and resolve' },
      ]
    : []
  const resolve = state.canResolveAll ? [{ value: 'resolve-all', label: 'Resolve all comments' }] : []
  return [{ value: 'copy', label: countLabel(state.threadCount) }, ...send, ...resolve]
}

// The entry of the PARENT menu's `items` that holds `CommentsBulkActionsOverflowItem`.
export const commentsBulkActionsOverflowEntry = (state: CommentsBulkActionsState): MenuItem => ({
  value: OVERFLOW_VALUE,
  label: 'Comment actions',
  disabled: state.threadCount === 0,
})

type FormatInput = Parameters<typeof formatAllThreadsForLlm>[0]

// What picking an action does: the hook's `copyForAgent`, `sendToAgent`, `sendToAgentAndResolve` and `resolveAll` as data. The caller copies `copy`, appends `append` to the agent input, and resolves when `resolve` is true, each in a Command.
export const commentsBulkActionOutcome = (action: CommentsBulkAction, input: FormatInput) => {
  const formatted = formatAllThreadsForLlm(input)
  switch (action) {
    case 'copy':
      return { copy: formatted, append: undefined, resolve: false }
    case 'send':
      return { copy: undefined, append: formatted, resolve: false }
    case 'send-and-resolve':
      return {
        copy: undefined,
        append: formatted.replace('</comments>', `\n\n${RESOLVED_COMMENTS_NOTE}\n</comments>`),
        resolve: true,
      }
    case 'resolve-all':
      return { copy: undefined, append: undefined, resolve: true }
  }
}

// `menu` is the parts of the menu that draws the items: a dropdown's, or the submenu's inside `CommentsBulkActionsOverflowItem`. The values are the ones in `commentsBulkActionItems`.
export const CommentsBulkActionsMenuItems = <Msg>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  state: CommentsBulkActionsState,
) => {
  if (state.threadCount === 0) {
    return [DropdownMenuItem(h, menu, { value: EMPTY_VALUE, children: ['No unresolved comments'] })]
  }
  const send = state.canSendToAgent
    ? [
        DropdownMenuSeparator(h, menu).key('separator-send'),
        DropdownMenuItem(h, menu, { value: 'send', children: ['Send all comments to agent'] }),
        DropdownMenuItem(h, menu, {
          value: 'send-and-resolve',
          children: ['Send all comments to agent and resolve'],
        }),
      ]
    : []
  const resolve = state.canResolveAll
    ? [
        DropdownMenuSeparator(h, menu).key('separator-resolve'),
        DropdownMenuItem(h, menu, { value: 'resolve-all', children: ['Resolve all comments'] }),
      ]
    : []
  return [DropdownMenuItem(h, menu, { value: 'copy', children: [countLabel(state.threadCount)] }), ...send, ...resolve]
}

// The "Comment actions" entry of another menu: `menu` is that menu's parts, whose `items` hold `commentsBulkActionsOverflowEntry(state)`. Give `key` (a submenu needs one).
export const CommentsBulkActionsOverflowItem = <Msg>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  input: {
    readonly key: string
    readonly state: CommentsBulkActionsState
    readonly onPicked: (action: CommentsBulkAction) => Msg
  },
) => {
  if (input.state.threadCount === 0) {
    return DropdownMenuItem(h, menu, { value: OVERFLOW_VALUE, children: ['Comment actions'] })
  }
  return DropdownMenuSub(h, {
    key: input.key,
    props: { items: commentsBulkActionItems(input.state), parentItem: OVERFLOW_VALUE },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => undefined,
      Picked: ({ value }) => (isCommentsBulkAction(value) ? input.onPicked(value) : undefined),
    },
    view: (sub) =>
      h.div.children(
        DropdownMenuSubTrigger(h, menu, sub, { value: OVERFLOW_VALUE, children: ['Comment actions'] }),
        DropdownMenuSubContent(h, sub, { children: CommentsBulkActionsMenuItems(h, sub, input.state) }),
      ),
  })
}

// The trigger's popup is drawn in place before the trigger, so the trigger's parent element is passed in:
// `CommentsBulkActionsDropdownView(h, { parent: h.div.class('flex'), state, onPicked })`. With no threads there is no popup, and `parent` is not used.
export const CommentsBulkActionsDropdownView = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly parent: DivElement<Msg>
    readonly state: CommentsBulkActionsState
    readonly class?: string | undefined
    readonly onPicked: (action: CommentsBulkAction) => Msg
  },
) => {
  const buttonClass = input.class ?? 'h-6 w-6'

  if (input.state.threadCount === 0) {
    return Tooltip(h, {
      key: input.key,
      props: {},
      view: (tooltip) =>
        TooltipSpanTrigger(tooltip, h.span.class('inline-flex')).children(
          Button(h, { variant: 'ghost', size: 'icon', class: buttonClass })
            .disabled(true)
            .attr('aria-label', 'No unresolved comments')
            .children(Icon(h, 'MessageSquareShare', MessageSquareShare, { class: 'h-3 w-3' })),
          TooltipContent(h, tooltip, { children: ['No unresolved comments'] }),
        ),
    })
  }

  return DropdownMenu(h, {
    key: input.key,
    props: { items: commentsBulkActionItems(input.state), align: 'end' },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => undefined,
      Picked: ({ value }) => (isCommentsBulkAction(value) ? input.onPicked(value) : undefined),
    },
    view: (menu) =>
      Tooltip(h, {
        key: input.key,
        props: {},
        view: (tooltip) =>
          input.parent.children(
            DropdownMenuContent(h, menu, { children: CommentsBulkActionsMenuItems(h, menu, input.state) }),
            TooltipTrigger(
              tooltip,
              DropdownMenuTrigger(
                menu,
                Button(h, { variant: 'ghost', size: 'icon', class: buttonClass })
                  // An explicit id keeps the kit's trigger key stable when the closure runs more than once per render.
                  .attr('id', h.id('comment-actions-trigger', input.key))
                  .attr('aria-label', 'Comment actions'),
              ),
            ).children(
              Icon(h, 'MessageSquareShare', MessageSquareShare, { class: 'h-3 w-3' }),
              TooltipContent(h, tooltip, { children: ['Comment actions'] }),
            ),
          ),
      }),
  })
}
