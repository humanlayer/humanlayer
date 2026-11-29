import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { DiffCommentsPanel, type DiffCommentsPanelFilter } from '../diff-review/diff-comments-panel'
import { DiffComparisonControl, type DiffComparison } from '../diff-review/diff-comparison-control'
import { DiffFileHeader } from '../diff-review/diff-file-header'
import { DiffFileSortToggle, type DiffFileSort } from '../diff-review/diff-file-sort-toggle'
import { OpenPullRequestBar } from '../diff-review/open-pull-request-bar'
import { ReviewScopeControl } from '../diff-review/review-scope-control'
import { DiffReviewControlsDemo } from './diff-review-controls.pair.ui'

const meta: Meta = { title: 'Ports/DiffReviewControls', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

const noop = () => {}

function ReactHeaders() {
  const [reviewed, setReviewed] = useState<ReadonlyArray<string>>(['b'])
  const [collapsed, setCollapsed] = useState<ReadonlyArray<string>>(['b'])
  const set = (list: ReadonlyArray<string>, id: string, on: boolean) =>
    on ? [...list.filter((existing) => existing !== id), id] : list.filter((existing) => existing !== id)
  const common = (fileId: string) => ({
    fileId,
    reviewed: reviewed.includes(fileId),
    collapsed: collapsed.includes(fileId),
    onReviewedChange: (next: boolean) => setReviewed((list) => set(list, fileId, next)),
    onCollapsedChange: (next: boolean) => setCollapsed((list) => set(list, fileId, next)),
  })
  return (
    <div className="flex w-[640px] flex-col gap-3 p-4">
      <DiffFileHeader
        {...common('a')}
        path="packages/ui/src/components/diff-review/diff-file-header.tsx"
        changeType="modified"
        additions={12}
        deletions={3}
        commentCount={2}
        onOpenInEditor={noop}
        onCopyLink={noop}
        onCopyPath={noop}
      />
      <DiffFileHeader
        {...common('b')}
        path="apps/riptide-ui/src/generated/schema.ts"
        changeType="added"
        additions={240}
        deletions={0}
        commentCount={1}
        generated
      />
      <DiffFileHeader
        {...common('c')}
        path="README.md"
        changeType="deleted"
        additions={0}
        deletions={18}
        keyboardFocused
        onCopyLink={noop}
      />
      <DiffFileHeader {...common('d')} path="src/old-name.ts" changeType="renamed" additions={1} deletions={1} />
    </div>
  )
}

export const ReactHeader: Story = { render: () => <ReactHeaders /> }
export const PortHeader: Story = { render: () => <Island component={DiffReviewControlsDemo} props={{ section: 'header' }} /> }

function ReactSort() {
  const [sort, setSort] = useState<DiffFileSort>('path')
  return (
    <div className="flex items-center gap-4 p-4">
      <DiffFileSortToggle sort={sort} onSortChange={setSort} />
      <DiffFileSortToggle sort="recent" className="h-6 px-1" onSortChange={setSort} />
    </div>
  )
}

export const ReactSortToggle: Story = { render: () => <ReactSort /> }
export const PortSortToggle: Story = { render: () => <Island component={DiffReviewControlsDemo} props={{ section: 'sort' }} /> }

function ReactScope() {
  const [hideReviewed, setHideReviewed] = useState(false)
  return (
    <div className="flex w-80 flex-col gap-4 p-4">
      <ReviewScopeControl hideReviewed={hideReviewed} totalCount={12} toReviewCount={5} onHideReviewedChange={setHideReviewed} />
      <ReviewScopeControl hideReviewed totalCount={3} toReviewCount={0} className="w-full" onHideReviewedChange={noop} />
    </div>
  )
}

export const ReactScopeControl: Story = { render: () => <ReactScope /> }
export const PortScopeControl: Story = { render: () => <Island component={DiffReviewControlsDemo} props={{ section: 'scope' }} /> }

function ReactPanel({ unresolvedCount, totalCount }: { unresolvedCount: number; totalCount: number }) {
  const [filter, setFilter] = useState<DiffCommentsPanelFilter>('unresolved')
  return (
    <div className="flex h-[420px] w-[360px] flex-col border">
      <DiffCommentsPanel
        filter={filter}
        onFilterChange={setFilter}
        unresolvedCount={unresolvedCount}
        totalCount={totalCount}
        onClose={noop}
      >
        {['First thread', 'Second thread'].map((title) => (
          <div key={title} className="border border-border bg-card p-3 text-sm">
            {title}
          </div>
        ))}
      </DiffCommentsPanel>
    </div>
  )
}

export const ReactCommentsPanel: Story = { render: () => <ReactPanel unresolvedCount={2} totalCount={3} /> }
export const PortCommentsPanel: Story = { render: () => <Island component={DiffReviewControlsDemo} props={{ section: 'panel' }} /> }
export const ReactCommentsPanelEmpty: Story = { render: () => <ReactPanel unresolvedCount={0} totalCount={0} /> }
export const PortCommentsPanelEmpty: Story = {
  render: () => <Island component={DiffReviewControlsDemo} props={{ section: 'panel-empty' }} />,
}
export const ReactCommentsPanelResolved: Story = { render: () => <ReactPanel unresolvedCount={0} totalCount={3} /> }
export const PortCommentsPanelResolved: Story = {
  render: () => <Island component={DiffReviewControlsDemo} props={{ section: 'panel-resolved' }} />,
}

function ReactComparison() {
  const [comparison, setComparison] = useState<DiffComparison>('since-last-review')
  return (
    <div className="flex justify-end p-8">
      <div className="flex items-center gap-2">
        <DiffComparisonControl comparison={comparison} onComparisonChange={setComparison} />
      </div>
    </div>
  )
}

export const ReactComparisonControl: Story = { render: () => <ReactComparison /> }
export const PortComparisonControl: Story = {
  render: () => <Island component={DiffReviewControlsDemo} props={{ section: 'comparison' }} />,
}

function ReactBars() {
  const delivery = { repoLabel: 'humanlayer', branch: 'feature/diff-review', onOpen: noop, onDismiss: noop }
  return (
    <div className="flex w-[720px] flex-col gap-3 p-4">
      <OpenPullRequestBar {...delivery} kind="send" pending={false} sent={false} />
      <OpenPullRequestBar {...delivery} kind="queue" pending={false} sent={false} demoted />
      <OpenPullRequestBar {...delivery} kind="copy" pending sent={false} />
      <OpenPullRequestBar {...delivery} kind="send" pending={false} sent={false} error="The agent is offline." />
      <OpenPullRequestBar {...delivery} kind="send" pending={false} sent />
      <OpenPullRequestBar {...delivery} kind="connect" />
      <OpenPullRequestBar {...delivery} kind="connect" demoted />
    </div>
  )
}

export const ReactPullRequestBar: Story = { render: () => <ReactBars /> }
export const PortPullRequestBar: Story = {
  render: () => <Island component={DiffReviewControlsDemo} props={{ section: 'pull-request-bar' }} />,
}
