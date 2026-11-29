import type { Meta, StoryObj } from '@storybook/react'

import { DiffCommentComposer } from '../diff-review/diff-comment-composer'
import { LegacyDiffCommentComposer } from './diff-comment-composer.legacy'

const meta: Meta = { title: 'Ports/DiffCommentComposer', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

const range = { start: 4, end: 6, side: 'additions' as const }

const accept = () => Promise.resolve(true)
const dismiss = () => {}

const draftKey = 'diff-comment:new:t1:r1:src%2Fapp.ts:new:4:new:6'

// The draft the composer reads on mount is the same for both, seeded before each renders.
const withDraft = (draft: string | undefined) => {
  if (draft === undefined) {
    window.sessionStorage.removeItem(draftKey)
  } else {
    window.sessionStorage.setItem(draftKey, JSON.stringify(draft))
  }
}

const frame = (children: React.ReactNode) => <div className="w-[640px] p-4">{children}</div>

const common = { taskId: 't1', repoId: 'r1', path: 'src/app.ts', patchHash: 'h1', range, onSubmit: accept, onDismiss: dismiss }

export const ReactEmpty: Story = {
  render: () => {
    withDraft(undefined)
    return frame(<LegacyDiffCommentComposer {...common} />)
  },
}
export const PortEmpty: Story = {
  render: () => {
    withDraft(undefined)
    return frame(<DiffCommentComposer {...common} />)
  },
}
export const ReactWithDraft: Story = {
  render: () => {
    withDraft('Rename this variable.')
    return frame(<LegacyDiffCommentComposer {...common} />)
  },
}
export const PortWithDraft: Story = {
  render: () => {
    withDraft('Rename this variable.')
    return frame(<DiffCommentComposer {...common} />)
  },
}
