import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { CommentEditor } from '../comment-editor'
import { CommentEditorPairDemo } from './comment-editor.pair.ui'

const meta = { title: 'Ports/CommentEditor', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

type Variant = 'default' | 'inline-reply' | 'inline-edit' | 'block-comment'

interface Case {
  variant: Variant
  initialValue: string
  showDiscard?: boolean
  disabled?: boolean
  error?: string | null
  currentUserDisplayName?: string
}

const ReactEditor = ({ variant, initialValue, showDiscard, disabled, error, currentUserDisplayName }: Case) => {
  const [value, setValue] = useState(initialValue)
  return (
    <div className="w-80 border border-border bg-card">
      <CommentEditor
        value={value}
        onChange={setValue}
        onSubmit={() => setValue('')}
        onCancel={() => {}}
        onDiscard={() => setValue('')}
        variant={variant}
        showDiscard={showDiscard}
        disabled={disabled}
        error={error}
        currentUserDisplayName={currentUserDisplayName}
      />
    </div>
  )
}

const portProps = (c: Case) => ({ ...c })

const cases = {
  DefaultEmpty: { variant: 'default', initialValue: '' },
  DefaultDraft: { variant: 'default', initialValue: 'A draft comment', showDiscard: true, currentUserDisplayName: 'Anna Chen' },
  InlineReplyEmpty: { variant: 'inline-reply', initialValue: '' },
  InlineReplyDraft: { variant: 'inline-reply', initialValue: 'Looks good', showDiscard: true, currentUserDisplayName: 'Anna Chen' },
  InlineEdit: { variant: 'inline-edit', initialValue: 'Edit this comment' },
  InlineEditSaving: { variant: 'inline-edit', initialValue: 'Edit this comment', disabled: true },
  InlineEditError: { variant: 'inline-edit', initialValue: 'Edit this comment', error: 'Could not save the comment.' },
  BlockComment: { variant: 'block-comment', initialValue: '' },
  BlockCommentDraft: { variant: 'block-comment', initialValue: 'A block comment draft' },
} satisfies Record<string, Case>

export const ReactDefaultEmpty: Story = { render: () => <ReactEditor {...cases.DefaultEmpty} /> }
export const PortDefaultEmpty: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.DefaultEmpty)} />,
}
export const ReactDefaultDraft: Story = { render: () => <ReactEditor {...cases.DefaultDraft} /> }
export const PortDefaultDraft: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.DefaultDraft)} />,
}
export const ReactInlineReplyEmpty: Story = { render: () => <ReactEditor {...cases.InlineReplyEmpty} /> }
export const PortInlineReplyEmpty: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.InlineReplyEmpty)} />,
}
export const ReactInlineReplyDraft: Story = { render: () => <ReactEditor {...cases.InlineReplyDraft} /> }
export const PortInlineReplyDraft: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.InlineReplyDraft)} />,
}
export const ReactInlineEdit: Story = { render: () => <ReactEditor {...cases.InlineEdit} /> }
export const PortInlineEdit: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.InlineEdit)} />,
}
export const ReactInlineEditSaving: Story = { render: () => <ReactEditor {...cases.InlineEditSaving} /> }
export const PortInlineEditSaving: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.InlineEditSaving)} />,
}
export const ReactInlineEditError: Story = { render: () => <ReactEditor {...cases.InlineEditError} /> }
export const PortInlineEditError: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.InlineEditError)} />,
}
export const ReactBlockComment: Story = { render: () => <ReactEditor {...cases.BlockComment} /> }
export const PortBlockComment: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.BlockComment)} />,
}
export const ReactBlockCommentDraft: Story = { render: () => <ReactEditor {...cases.BlockCommentDraft} /> }
export const PortBlockCommentDraft: Story = {
  render: () => <Island component={CommentEditorPairDemo} props={portProps(cases.BlockCommentDraft)} />,
}
