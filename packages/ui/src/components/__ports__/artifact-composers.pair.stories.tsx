import type { Meta, StoryObj } from '@storybook/react'

import type { AnchorV2 } from '../../artifact-viewer-v2/anchor/types'
import { BlockCommentComposer } from '../../artifact-viewer-v2/compose/BlockCommentComposer'
import { ReplyComposer } from '../../artifact-viewer-v2/compose/ReplyComposer'
import { LegacyBlockCommentComposer } from './block-comment-composer.legacy'
import { LegacyReplyComposer } from './reply-composer.legacy'

const meta = { title: 'Ports/ArtifactComposers', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const accept = () => Promise.resolve(true)
const noop = () => {}

const REPLY_KEY = 'comment:reply:root-1'
const BLOCK_KEY = 'comment:new:artifact-1'

// The draft both composers read on mount is the same for each, seeded before it renders.
const withDraft = (key: string, draft: string | undefined) => {
  if (draft === undefined) {
    window.sessionStorage.removeItem(key)
  } else {
    window.sessionStorage.setItem(key, JSON.stringify(draft))
  }
}

const BLOCK_TEXT = 'The first paragraph of the artifact.'
const POINT = { blockType: 'paragraph', blockText: BLOCK_TEXT, previousBlockText: null, nextBlockText: null }
const ANCHOR: AnchorV2 = {
  v: 2,
  scope: 'block',
  selectedText: BLOCK_TEXT,
  start: { ...POINT, offset: 0 },
  end: { ...POINT, offset: BLOCK_TEXT.length },
}

const BLOCK_RECT = new DOMRect(80, 40, 300, 24)

function ReplyFrame({ children }: { children: React.ReactNode }) {
  return <div className="artifact-viewer-v2 w-[360px] p-4">{children}</div>
}

const replyProps = { rootCommentId: 'root-1', onSubmit: accept, currentUserDisplayName: 'Ada Lovelace' }

export const ReactReplyEmpty: Story = {
  render: () => {
    withDraft(REPLY_KEY, undefined)
    return (
      <ReplyFrame>
        <LegacyReplyComposer {...replyProps} onDismiss={noop} />
      </ReplyFrame>
    )
  },
}
export const PortReplyEmpty: Story = {
  render: () => {
    withDraft(REPLY_KEY, undefined)
    return (
      <ReplyFrame>
        <ReplyComposer {...replyProps} onDismiss={noop} />
      </ReplyFrame>
    )
  },
}
export const ReactReplyDraft: Story = {
  render: () => {
    withDraft(REPLY_KEY, 'Agreed, but keep the second paragraph.')
    return (
      <ReplyFrame>
        <LegacyReplyComposer {...replyProps} onDismiss={noop} />
      </ReplyFrame>
    )
  },
}
export const PortReplyDraft: Story = {
  render: () => {
    withDraft(REPLY_KEY, 'Agreed, but keep the second paragraph.')
    return (
      <ReplyFrame>
        <ReplyComposer {...replyProps} onDismiss={noop} />
      </ReplyFrame>
    )
  },
}

const blockProps = {
  artifactId: 'artifact-1',
  anchor: ANCHOR,
  blockRect: BLOCK_RECT,
  onSubmit: accept,
  onCloseComposer: noop,
  onDismissTarget: noop,
  onSubmitVerdict: noop,
  currentUserDisplayName: 'Ada Lovelace',
}

export const ReactBlockEmpty: Story = {
  render: () => {
    withDraft(BLOCK_KEY, undefined)
    return (
      <div className="artifact-viewer-v2 h-[360px] w-[640px]">
        <LegacyBlockCommentComposer {...blockProps} />
      </div>
    )
  },
}
export const PortBlockEmpty: Story = {
  render: () => {
    withDraft(BLOCK_KEY, undefined)
    return (
      <div className="artifact-viewer-v2 h-[360px] w-[640px]">
        <BlockCommentComposer {...blockProps} />
      </div>
    )
  },
}
export const ReactBlockDraft: Story = {
  render: () => {
    withDraft(BLOCK_KEY, 'Tighten this paragraph.')
    return (
      <div className="artifact-viewer-v2 h-[360px] w-[640px]">
        <LegacyBlockCommentComposer {...blockProps} />
      </div>
    )
  },
}
export const PortBlockDraft: Story = {
  render: () => {
    withDraft(BLOCK_KEY, 'Tighten this paragraph.')
    return (
      <div className="artifact-viewer-v2 h-[360px] w-[640px]">
        <BlockCommentComposer {...blockProps} />
      </div>
    )
  },
}
