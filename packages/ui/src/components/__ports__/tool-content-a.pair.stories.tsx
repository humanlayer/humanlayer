import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { ApplyPatchToolCallContent } from '../conversation-stream/tool-content/apply-patch-tool-call-content'
import { BashToolCallContent } from '../conversation-stream/tool-content/bash-tool-call-content'
import { CommentGetToolCallContent } from '../conversation-stream/tool-content/comment-get-tool-call-content'
import { CommentReplyToolCallContent } from '../conversation-stream/tool-content/comment-reply-tool-call-content'
import { CommentResolveToolCallContent } from '../conversation-stream/tool-content/comment-resolve-tool-call-content'
import { EditToolCallContent } from '../conversation-stream/tool-content/edit-tool-call-content'
import { GlobToolCallContent } from '../conversation-stream/tool-content/glob-tool-call-content'
import { GrepToolCallContent } from '../conversation-stream/tool-content/grep-tool-call-content'
import {
  BashCases,
  editInput,
  globResult,
  grepResult,
  patchAdd,
  patchMulti,
  type ToolContentACase,
  ToolContentADemo,
} from './tool-content-a.pair.ui'

const meta = {
  title: 'Ports/ToolContentA',
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <div className="w-[640px] p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const open = () => {}

const reactOf = (id: ToolContentACase) => {
  switch (id) {
    case 'BashPlain':
      return <BashToolCallContent {...BashCases.Plain} />
    case 'BashFocused':
      return <BashToolCallContent {...BashCases.Focused} />
    case 'BashDenied':
      return <BashToolCallContent {...BashCases.Denied} />
    case 'BashPending':
      return <BashToolCallContent {...BashCases.Pending} />
    case 'Edit':
      return <EditToolCallContent toolInput={editInput} workingDir="/repo" />
    case 'EditFocusedOpen':
      return <EditToolCallContent toolInput={editInput} workingDir="/repo" isFocused onOpenFile={open} />
    case 'PatchAdd':
      return <ApplyPatchToolCallContent toolInput={patchAdd} isFocused onOpenFile={open} />
    case 'PatchMulti':
      return <ApplyPatchToolCallContent toolInput={patchMulti} approvalStatus="approved" />
    case 'Glob':
      return <GlobToolCallContent toolInput={{ pattern: '**/*.ts', path: 'src' }} toolResultContent="src/a.ts" />
    case 'GlobMany':
      return (
        <GlobToolCallContent
          toolInput={{ pattern: '**/*.ts' }}
          toolResultContent={globResult}
          isFocused
          approvalStatus="pending"
        />
      )
    case 'Grep':
      return (
        <GrepToolCallContent
          toolInput={{ pattern: 'useState', path: 'src' }}
          toolResultContent={globResult}
          isFocused
        />
      )
    case 'GrepCount':
      return (
        <GrepToolCallContent
          toolInput={{ pattern: 'useState', output_mode: 'count' }}
          toolResultContent={grepResult}
        />
      )
    case 'CommentGet':
      return (
        <CommentGetToolCallContent
          toolInput={{ artifact_filename: 'plan.md' }}
          isCompleted
          toolResultContent='<comment id="1">a</comment><comment id="2">b</comment>'
          isFocused
        />
      )
    case 'CommentReply':
      return (
        <CommentReplyToolCallContent
          toolInput={{ artifact_filename: 'plan.md', comment_id: '1', content: 'Done, thanks\nmore' }}
          isFocused
        />
      )
    case 'CommentResolve':
      return (
        <CommentResolveToolCallContent
          toolInput={{ artifact_filename: 'plan.md', comment_ids: ['1', '2'], deleted: true }}
          approvalStatus="approved"
        />
      )
  }
}

const react = (id: ToolContentACase): Story => ({ render: () => reactOf(id) })
const port = (id: ToolContentACase): Story => ({ render: () => <Island component={ToolContentADemo} props={{ id }} /> })

export const ReactBashPlain = react('BashPlain')
export const PortBashPlain = port('BashPlain')
export const ReactBashFocused = react('BashFocused')
export const PortBashFocused = port('BashFocused')
export const ReactBashDenied = react('BashDenied')
export const PortBashDenied = port('BashDenied')
export const ReactBashPending = react('BashPending')
export const PortBashPending = port('BashPending')
export const ReactEdit = react('Edit')
export const PortEdit = port('Edit')
export const ReactEditFocusedOpen = react('EditFocusedOpen')
export const PortEditFocusedOpen = port('EditFocusedOpen')
export const ReactPatchAdd = react('PatchAdd')
export const PortPatchAdd = port('PatchAdd')
export const ReactPatchMulti = react('PatchMulti')
export const PortPatchMulti = port('PatchMulti')
export const ReactGlob = react('Glob')
export const PortGlob = port('Glob')
export const ReactGlobMany = react('GlobMany')
export const PortGlobMany = port('GlobMany')
export const ReactGrep = react('Grep')
export const PortGrep = port('Grep')
export const ReactGrepCount = react('GrepCount')
export const PortGrepCount = port('GrepCount')
export const ReactCommentGet = react('CommentGet')
export const PortCommentGet = port('CommentGet')
export const ReactCommentReply = react('CommentReply')
export const PortCommentReply = port('CommentReply')
export const ReactCommentResolve = react('CommentResolve')
export const PortCommentResolve = port('CommentResolve')
