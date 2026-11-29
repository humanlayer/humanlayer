import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { WebFetchToolCallContent } from '../conversation-stream/tool-content/web-fetch-tool-call-content'
import { WebSearchToolCallContent } from '../conversation-stream/tool-content/web-search-tool-call-content'
import { WriteToolCallContent } from '../conversation-stream/tool-content/write-tool-call-content'
import {
  fetchInput,
  filteredSearchInput,
  longFetchResult,
  searchInput,
  searchResult,
  type ToolContentBCase,
  ToolContentBDemo,
  writeInput,
  writeSnapshot,
} from './tool-content-b.pair.ui'

const meta = {
  title: 'Ports/ToolContentB',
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

const reactOf = (id: ToolContentBCase) => {
  switch (id) {
    case 'FetchPlain':
      return <WebFetchToolCallContent toolInput={{ url: fetchInput.url }} />
    case 'FetchFocused':
      return (
        <WebFetchToolCallContent
          toolInput={fetchInput}
          toolResultContent={longFetchResult}
          isFocused
          isGroupItem
        />
      )
    case 'FetchPending':
      return <WebFetchToolCallContent toolInput={fetchInput} approvalStatus="pending" toolResultContent="ok" />
    case 'SearchPlain':
      return <WebSearchToolCallContent toolInput={searchInput} />
    case 'SearchFiltered':
      return <WebSearchToolCallContent toolInput={filteredSearchInput} approvalStatus="approved" />
    case 'SearchFocused':
      return <WebSearchToolCallContent toolInput={searchInput} toolResultContent={searchResult} isFocused />
    case 'WriteNew':
      return <WriteToolCallContent toolInput={writeInput} workingDir="/repo" />
    case 'WriteOverwriteFocused':
      return (
        <WriteToolCallContent
          toolInput={writeInput}
          workingDir="/repo"
          fileSnapshot={writeSnapshot}
          isFocused
          onOpenFile={open}
        />
      )
    case 'WriteDenied':
      return (
        <WriteToolCallContent
          toolInput={writeInput}
          workingDir="/repo"
          approvalStatus="denied"
          toolResultContent="denied by user"
        />
      )
  }
}

const react = (id: ToolContentBCase): Story => ({ render: () => reactOf(id) })
const port = (id: ToolContentBCase): Story => ({ render: () => <Island component={ToolContentBDemo} props={{ id }} /> })

export const ReactFetchPlain = react('FetchPlain')
export const PortFetchPlain = port('FetchPlain')
export const ReactFetchFocused = react('FetchFocused')
export const PortFetchFocused = port('FetchFocused')
export const ReactFetchPending = react('FetchPending')
export const PortFetchPending = port('FetchPending')
export const ReactSearchPlain = react('SearchPlain')
export const PortSearchPlain = port('SearchPlain')
export const ReactSearchFiltered = react('SearchFiltered')
export const PortSearchFiltered = port('SearchFiltered')
export const ReactSearchFocused = react('SearchFocused')
export const PortSearchFocused = port('SearchFocused')
export const ReactWriteNew = react('WriteNew')
export const PortWriteNew = port('WriteNew')
export const ReactWriteOverwriteFocused = react('WriteOverwriteFocused')
export const PortWriteOverwriteFocused = port('WriteOverwriteFocused')
export const ReactWriteDenied = react('WriteDenied')
export const PortWriteDenied = port('WriteDenied')
