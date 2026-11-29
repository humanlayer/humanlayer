import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { CodeViewStack } from '../diff-review/code-view-stack'
import { CodeViewStackPairDemo } from './code-view-stack.pair.ui'
import { pairComparisons, pairFiles, pairProjectedComments, pairTaskId } from './code-view-stack.pair.data'

const meta = { title: 'Ports/CodeViewStack', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const toggled = (current: ReadonlySet<string>, id: string, on: boolean) => {
  const next = new Set(current)
  if (on) {
    next.add(id)
  } else {
    next.delete(id)
  }
  return next
}

function ReactStack({
  diffStyle,
  withComments,
  initiallyCollapsed,
}: {
  diffStyle: 'unified' | 'split'
  withComments: boolean
  initiallyCollapsed: boolean
}) {
  const [reviewedIds, setReviewedIds] = useState<ReadonlySet<string>>(new Set())
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(
    initiallyCollapsed ? new Set(['alpha']) : new Set(),
  )
  return (
    <div className="flex h-screen flex-col">
      <CodeViewStack
        files={pairFiles}
        comparisons={pairComparisons}
        diffStyle={diffStyle}
        comments={withComments ? pairProjectedComments() : undefined}
        taskId={withComments ? pairTaskId : undefined}
        onReplyComment={async () => true}
        onResolveComment={() => {}}
        onDeliverThread={() => {}}
        reviewedIds={reviewedIds}
        collapsedIds={collapsedIds}
        onReviewedChange={(file, reviewed) => setReviewedIds((current) => toggled(current, file.id, reviewed))}
        onCollapsedChange={(file, collapsed) => setCollapsedIds((current) => toggled(current, file.id, collapsed))}
      />
    </div>
  )
}

const port = (props: { diffStyle: 'unified' | 'split'; withComments: boolean; initiallyCollapsed: boolean }) => (
  <Island component={CodeViewStackPairDemo} props={props} />
)

export const ReactUnified: Story = {
  render: () => <ReactStack diffStyle="unified" withComments={false} initiallyCollapsed={false} />,
}
export const PortUnified: Story = {
  render: () => port({ diffStyle: 'unified', withComments: false, initiallyCollapsed: false }),
}
export const ReactCollapsed: Story = {
  render: () => <ReactStack diffStyle="unified" withComments={false} initiallyCollapsed />,
}
export const PortCollapsed: Story = {
  render: () => port({ diffStyle: 'unified', withComments: false, initiallyCollapsed: true }),
}
export const ReactSplitComments: Story = {
  render: () => <ReactStack diffStyle="split" withComments initiallyCollapsed={false} />,
}
export const PortSplitComments: Story = {
  render: () => port({ diffStyle: 'split', withComments: true, initiallyCollapsed: false }),
}
