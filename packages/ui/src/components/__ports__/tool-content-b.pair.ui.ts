import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { WebFetchToolCallContent } from '../conversation-stream/tool-content/web-fetch-tool-call-content.ui'
import { WebSearchToolCallContent } from '../conversation-stream/tool-content/web-search-tool-call-content.ui'
import { WriteToolCallContent } from '../conversation-stream/tool-content/write-tool-call-content.ui'

export const ToolContentBCases = [
  'FetchPlain',
  'FetchFocused',
  'FetchPending',
  'SearchPlain',
  'SearchFiltered',
  'SearchFocused',
  'WriteNew',
  'WriteOverwriteFocused',
  'WriteDenied',
] as const

export type ToolContentBCase = (typeof ToolContentBCases)[number]

export const fetchInput = { url: 'https://example.com/docs/getting-started', prompt: 'Summarize the install steps' }
export const longFetchResult = 'x'.repeat(4096)
export const searchInput = { query: 'effect ui framework' }
export const filteredSearchInput = {
  query: 'effect ui',
  allowed_domains: ['effect.website', 'github.com', 'npmjs.com'],
  blocked_domains: ['spam.example'],
}
export const searchResult = 'Found 12 results\nline two'
export const writeInput = { file_path: '/repo/src/greet.ts', content: 'export const greet = () => "hi"\n' }
export const writeSnapshot = 'export const greet = () => "hello"\n'

const Message = UiSchema.TaggedEnum({ OpenedFile: { path: Schema.String } })

export const ToolContentBDemo = Html.component({
  name: 'ToolContentBDemo',
  props: Schema.Struct({ id: Schema.Literals(ToolContentBCases) }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: { OpenedFile: ($) => $.model },
  view: (h) => {
    const open = (path: string) => Message.OpenedFile({ path })
    switch (h.props.id) {
      case 'FetchPlain':
        return WebFetchToolCallContent(h, { toolInput: { url: fetchInput.url } })
      case 'FetchFocused':
        return WebFetchToolCallContent(h, {
          toolInput: fetchInput,
          toolResultContent: longFetchResult,
          isFocused: true,
          isGroupItem: true,
        })
      case 'FetchPending':
        return WebFetchToolCallContent(h, { toolInput: fetchInput, approvalStatus: 'pending', toolResultContent: 'ok' })
      case 'SearchPlain':
        return WebSearchToolCallContent(h, { toolInput: searchInput })
      case 'SearchFiltered':
        return WebSearchToolCallContent(h, { toolInput: filteredSearchInput, approvalStatus: 'approved' })
      case 'SearchFocused':
        return WebSearchToolCallContent(h, { toolInput: searchInput, toolResultContent: searchResult, isFocused: true })
      case 'WriteNew':
        return WriteToolCallContent(h, { toolInput: writeInput, workingDir: '/repo' })
      case 'WriteOverwriteFocused':
        return WriteToolCallContent(h, {
          toolInput: writeInput,
          workingDir: '/repo',
          fileSnapshot: writeSnapshot,
          isFocused: true,
          onOpenFile: open,
        })
      case 'WriteDenied':
        return WriteToolCallContent(h, {
          toolInput: writeInput,
          workingDir: '/repo',
          approvalStatus: 'denied',
          toolResultContent: 'denied by user',
        })
    }
  },
})
