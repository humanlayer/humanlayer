import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DiffCommentsPanel } from './diff-comments-panel.ui'
import { DiffComparisonControl } from './diff-comparison-control.ui'
import { DiffFileHeader } from './diff-file-header.ui'
import { DiffFileSortToggle } from './diff-file-sort-toggle.ui'
import { OpenPullRequestBar } from './open-pull-request-bar.ui'
import { ReviewScopeControl } from './review-scope-control.ui'

const Sort = Schema.Literals(['path', 'recent'])
const Filter = Schema.Literals(['unresolved', 'all'])
const Comparison = Schema.Literals(['since-last-review', 'since-task-start'])

const DemoMessage = UiSchema.TaggedEnum({
  ChangedSort: { sort: Sort },
  ChangedHideReviewed: { hideReviewed: Schema.Boolean },
  ChangedFilter: { filter: Filter },
  ChangedComparison: { comparison: Comparison },
  ChangedReviewed: { fileId: Schema.String, reviewed: Schema.Boolean },
  ChangedCollapsed: { fileId: Schema.String, collapsed: Schema.Boolean },
  ClickedDemoAction: {},
})

const toggled = (ids: ReadonlyArray<string>, id: string, on: boolean) =>
  on ? [...ids.filter((existing) => existing !== id), id] : ids.filter((existing) => existing !== id)

export const DiffReviewControlsSections = [
  'header',
  'sort',
  'scope',
  'panel',
  'panel-empty',
  'panel-resolved',
  'comparison',
  'pull-request-bar',
] as const
export type DiffReviewControlsSection = (typeof DiffReviewControlsSections)[number]

// One demo component draws every diff-review control, picked by `section`.
export const DiffReviewControlsDemo = Html.component({
  name: 'DiffReviewControlsDemo',
  props: Schema.Struct({ section: Schema.Literals(DiffReviewControlsSections) }),
  model: Schema.Struct({
    sort: Sort,
    hideReviewed: Schema.Boolean,
    filter: Filter,
    comparison: Comparison,
    reviewedIds: Schema.Array(Schema.String),
    collapsedIds: Schema.Array(Schema.String),
  }),
  message: DemoMessage,
}).make({
  init: () => ({
    sort: 'path' as const,
    hideReviewed: false,
    filter: 'unresolved' as const,
    comparison: 'since-last-review' as const,
    reviewedIds: ['b'],
    collapsedIds: ['b'],
  }),
  update: {
    ChangedSort: ($, { sort }) => $.evolve({ sort }),
    ChangedHideReviewed: ($, { hideReviewed }) => $.evolve({ hideReviewed }),
    ChangedFilter: ($, { filter }) => $.evolve({ filter }),
    ChangedComparison: ($, { comparison }) => $.evolve({ comparison }),
    ChangedReviewed: ($, { fileId, reviewed }) =>
      $.evolve({ reviewedIds: toggled($.model.reviewedIds, fileId, reviewed) }),
    ChangedCollapsed: ($, { fileId, collapsed }) =>
      $.evolve({ collapsedIds: toggled($.model.collapsedIds, fileId, collapsed) }),
    ClickedDemoAction: ($) => $.model,
  },
  view: (h, model) => {
    const section = h.props.section
    if (section === 'header') {
      const common = (fileId: string) => ({
        fileId,
        reviewed: model.reviewedIds.includes(fileId),
        collapsed: model.collapsedIds.includes(fileId),
        onReviewedChange: (reviewed: boolean) => DemoMessage.ChangedReviewed({ fileId, reviewed }),
        onCollapsedChange: (collapsed: boolean) => DemoMessage.ChangedCollapsed({ fileId, collapsed }),
      })
      return h.div.class('flex w-[640px] flex-col gap-3 p-4').children(
        DiffFileHeader(h, {
          ...common('a'),
          path: 'packages/ui/src/components/diff-review/diff-file-header.tsx',
          changeType: 'modified',
          additions: 12,
          deletions: 3,
          commentCount: 2,
          onOpenInEditor: DemoMessage.ClickedDemoAction(),
          onCopyLink: DemoMessage.ClickedDemoAction(),
          onCopyPath: DemoMessage.ClickedDemoAction(),
        }),
        DiffFileHeader(h, {
          ...common('b'),
          path: 'apps/riptide-ui/src/generated/schema.ts',
          changeType: 'added',
          additions: 240,
          deletions: 0,
          commentCount: 1,
          generated: true,
        }),
        DiffFileHeader(h, {
          ...common('c'),
          path: 'README.md',
          changeType: 'deleted',
          additions: 0,
          deletions: 18,
          keyboardFocused: true,
          onCopyLink: DemoMessage.ClickedDemoAction(),
        }),
        DiffFileHeader(h, {
          ...common('d'),
          path: 'src/old-name.ts',
          changeType: 'renamed',
          additions: 1,
          deletions: 1,
        }),
      )
    }
    if (section === 'sort') {
      return h.div.class('flex items-center gap-4 p-4').children(
        DiffFileSortToggle(h, { sort: model.sort, onSortChange: (sort) => DemoMessage.ChangedSort({ sort }) }),
        DiffFileSortToggle(h, {
          sort: 'recent',
          class: 'h-6 px-1',
          onSortChange: (sort) => DemoMessage.ChangedSort({ sort }),
        }),
      )
    }
    if (section === 'scope') {
      return h.div.class('flex w-80 flex-col gap-4 p-4').children(
        ReviewScopeControl(h, {
          key: 'live',
          hideReviewed: model.hideReviewed,
          totalCount: 12,
          toReviewCount: 5,
          onHideReviewedChange: (hideReviewed) => DemoMessage.ChangedHideReviewed({ hideReviewed }),
        }),
        ReviewScopeControl(h, {
          key: 'fixed',
          hideReviewed: true,
          totalCount: 3,
          toReviewCount: 0,
          class: 'w-full',
          onHideReviewedChange: (hideReviewed) => DemoMessage.ChangedHideReviewed({ hideReviewed }),
        }),
      )
    }
    if (section === 'comparison') {
      return h.div.class('flex justify-end p-8').children(
        DiffComparisonControl(h, {
          key: 'comparison',
          parent: h.div.class('flex items-center gap-2'),
          comparison: model.comparison,
          onComparisonChange: (comparison) => DemoMessage.ChangedComparison({ comparison }),
        }),
      )
    }
    if (section === 'pull-request-bar') {
      const send = { onOpen: DemoMessage.ClickedDemoAction(), onDismiss: DemoMessage.ClickedDemoAction() }
      const delivery = { repoLabel: 'humanlayer', branch: 'feature/diff-review', pending: false, sent: false }
      return h.div.class('flex w-[720px] flex-col gap-3 p-4').children(
        OpenPullRequestBar(h, { ...delivery, ...send, kind: 'send' }).key('send'),
        OpenPullRequestBar(h, { ...delivery, ...send, kind: 'queue', demoted: true }).key('queue'),
        OpenPullRequestBar(h, { ...delivery, ...send, kind: 'copy', pending: true }).key('pending'),
        OpenPullRequestBar(h, { ...delivery, ...send, kind: 'send', error: 'The agent is offline.' }).key('error'),
        OpenPullRequestBar(h, { ...delivery, ...send, kind: 'send', sent: true }).key('sent'),
        OpenPullRequestBar(h, { repoLabel: 'humanlayer', branch: 'feature/diff-review', kind: 'connect', ...send }).key(
          'connect',
        ),
        OpenPullRequestBar(h, {
          repoLabel: 'humanlayer',
          branch: 'feature/diff-review',
          kind: 'connect',
          demoted: true,
          ...send,
        }).key('connect-demoted'),
      )
    }
    const counts =
      section === 'panel' ? { unresolvedCount: 2, totalCount: 3 } : section === 'panel-empty' ? { unresolvedCount: 0, totalCount: 0 } : { unresolvedCount: 0, totalCount: 3 }
    return h.div.class('flex h-[420px] w-[360px] flex-col border').children(
      DiffCommentsPanel(h, {
        key: 'panel',
        filter: model.filter,
        onFilterChange: (filter) => DemoMessage.ChangedFilter({ filter }),
        onClose: DemoMessage.ClickedDemoAction(),
        ...counts,
        children: ['First thread', 'Second thread'].map((title) =>
          h.div.key(title).class('border border-border bg-card p-3 text-sm').children(title),
        ),
      }),
    )
  },
})
