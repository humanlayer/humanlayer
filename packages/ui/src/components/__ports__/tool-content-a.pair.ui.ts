import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ApplyPatchToolCallContent } from '../conversation-stream/tool-content/apply-patch-tool-call-content.ui'
import { BashToolCallContent } from '../conversation-stream/tool-content/bash-tool-call-content.ui'
import { CommentGetToolCallContent } from '../conversation-stream/tool-content/comment-get-tool-call-content.ui'
import { CommentReplyToolCallContent } from '../conversation-stream/tool-content/comment-reply-tool-call-content.ui'
import { CommentResolveToolCallContent } from '../conversation-stream/tool-content/comment-resolve-tool-call-content.ui'
import { EditToolCallContent } from '../conversation-stream/tool-content/edit-tool-call-content.ui'
import { GlobToolCallContent } from '../conversation-stream/tool-content/glob-tool-call-content.ui'
import { GrepToolCallContent } from '../conversation-stream/tool-content/grep-tool-call-content.ui'

const addPatch = `*** Begin Patch
*** Add File: docs/notes.md
+# Notes
+
+first line
+second line
*** End Patch`

const updatePatch = `*** Begin Patch
*** Update File: src/a.ts
@@
 const a = 1
-const b = 2
+const b = 3
 const c = 4
*** Update File: src/b.ts
@@
-old
+new
*** Delete File: src/gone.ts
*** End Patch`

export const BashCases = {
  Plain: { toolInput: { command: 'npm run build', description: 'Build the project' }, isFocused: false },
  Focused: {
    toolInput: { command: 'bun test', timeout: 5000, run_in_background: true },
    toolResultContent: 'ok\n3 passed\nexit code: 0',
    isFocused: true,
  },
  Denied: { toolInput: { command: 'rm -rf build' }, approvalStatus: 'denied', toolResultContent: 'denied by user' },
  Pending: { toolInput: { command: 'git push' }, approvalStatus: 'pending', isGroupItem: true },
} as const

export const ToolContentACases = [
  'BashPlain',
  'BashFocused',
  'BashDenied',
  'BashPending',
  'Edit',
  'EditFocusedOpen',
  'PatchAdd',
  'PatchMulti',
  'Glob',
  'GlobMany',
  'Grep',
  'GrepCount',
  'CommentGet',
  'CommentReply',
  'CommentResolve',
] as const

export type ToolContentACase = (typeof ToolContentACases)[number]

export const editInput = { file_path: '/repo/src/greet.ts', old_string: 'const a = 1\n', new_string: 'const a = 2\n' }
export const patchAdd = { patch_text: addPatch }
export const patchMulti = { patch_text: updatePatch }
export const globResult = 'src/a.ts\nsrc/b.ts\nsrc/c.ts'
export const grepResult = 'src/a.ts:3\nsrc/b.ts:1'

const Message = UiSchema.TaggedEnum({ OpenedFile: { path: Schema.String } })

export const ToolContentADemo = Html.component({
  name: 'ToolContentADemo',
  props: Schema.Struct({ id: Schema.Literals(ToolContentACases) }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { OpenedFile: ($) => $.model },
  view: (h) => {
    const open = (path: string) => Message.OpenedFile({ path })
    switch (h.props.id) {
      case 'BashPlain':
        return BashToolCallContent(h, { props: BashCases.Plain })
      case 'BashFocused':
        return BashToolCallContent(h, { props: BashCases.Focused })
      case 'BashDenied':
        return BashToolCallContent(h, { props: BashCases.Denied })
      case 'BashPending':
        return BashToolCallContent(h, { props: BashCases.Pending })
      case 'Edit':
        return EditToolCallContent(h, { toolInput: editInput, workingDir: '/repo' })
      case 'EditFocusedOpen':
        return EditToolCallContent(h, { toolInput: editInput, workingDir: '/repo', isFocused: true, onOpenFile: open })
      case 'PatchAdd':
        return ApplyPatchToolCallContent(h, { toolInput: patchAdd, isFocused: true, onOpenFile: open })
      case 'PatchMulti':
        return ApplyPatchToolCallContent(h, { toolInput: patchMulti, approvalStatus: 'approved' })
      case 'Glob':
        return GlobToolCallContent(h, { toolInput: { pattern: '**/*.ts', path: 'src' }, toolResultContent: 'src/a.ts' })
      case 'GlobMany':
        return GlobToolCallContent(h, {
          toolInput: { pattern: '**/*.ts' },
          toolResultContent: globResult,
          isFocused: true,
          approvalStatus: 'pending',
        })
      case 'Grep':
        return GrepToolCallContent(h, {
          toolInput: { pattern: 'useState', path: 'src' },
          toolResultContent: globResult,
          isFocused: true,
        })
      case 'GrepCount':
        return GrepToolCallContent(h, {
          toolInput: { pattern: 'useState', output_mode: 'count' },
          toolResultContent: grepResult,
        })
      case 'CommentGet':
        return CommentGetToolCallContent(h, {
          toolInput: { artifact_filename: 'plan.md' },
          isCompleted: true,
          toolResultContent: '<comment id="1">a</comment><comment id="2">b</comment>',
          isFocused: true,
        })
      case 'CommentReply':
        return CommentReplyToolCallContent(h, {
          toolInput: { artifact_filename: 'plan.md', comment_id: '1', content: 'Done, thanks\nmore' },
          isFocused: true,
        })
      case 'CommentResolve':
        return CommentResolveToolCallContent(h, {
          toolInput: { artifact_filename: 'plan.md', comment_ids: ['1', '2'], deleted: true },
          approvalStatus: 'approved',
        })
    }
  },
})
