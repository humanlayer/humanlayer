import type { Html } from '@effect/ui/html'

import { Tabs, TabsList, TabsRoot, TabsTrigger } from '../tabs.ui'

const SCOPE_TABS = [{ value: 'all' }, { value: 'to-review' }]

// `ReviewScopeControl(h, { key?, hideReviewed, totalCount, toReviewCount, onHideReviewedChange: (hideReviewed) => Msg, class? })`.
// It draws a `Tabs` owner, so give it a `key` when a view draws more than one.
export const ReviewScopeControl = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly hideReviewed: boolean
    readonly totalCount: number
    readonly toReviewCount: number
    readonly onHideReviewedChange: (hideReviewed: boolean) => Msg
    readonly class?: string | undefined
  },
) =>
  Tabs(h, {
    key: input.key,
    props: { value: input.hideReviewed ? 'to-review' : 'all', tabs: SCOPE_TABS, variant: 'underline' },
    onEmit: { Selected: ({ value }) => input.onHideReviewedChange(value === 'to-review') },
    view: (tabs) =>
      TabsRoot(h, tabs, { class: input.class }).children(
        TabsList(h, tabs, {
          variant: 'underline',
          class:
            "relative gap-1 after:absolute after:inset-x-0 after:bottom-0 after:z-0 after:h-0.5 after:bg-border/60 after:content-['']",
        })
          .attr('aria-label', 'Review scope')
          .children(
            TabsTrigger(h, tabs, { value: 'all', class: 'relative z-10 flex-none px-2 text-xs' }).children(
              `All (${input.totalCount})`,
            ),
            TabsTrigger(h, tabs, { value: 'to-review', class: 'relative z-10 flex-none px-2 text-xs' }).children(
              `To review (${input.toReviewCount})`,
            ),
          ),
      ),
  })
