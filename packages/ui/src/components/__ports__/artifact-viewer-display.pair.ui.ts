import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactViewerDisplay } from '../../artifact-viewer-v2/viewer/ArtifactViewerDisplay.ui'

export const ViewerDisplayVariant = Schema.Literals(['markdown', 'markdown-raw', 'json', 'jsonl', 'text', 'searched', 'json-searched'])
export type ViewerDisplayVariant = Schema.Schema.Type<typeof ViewerDisplayVariant>

const MARKDOWN = '# Title\n\nSome **bold** text.\n'
const JSON_CONTENT = JSON.stringify({ service: 'riptide', healthy: true, ports: [3000, 5174] }, null, 2)
const JSONL_CONTENT = '{"event":"started","id":1}\n{"event":"finished","id":1}\n'
const TEXT = 'const answer = 42\nconsole.log(answer)\nexport default answer\n'

export interface ViewerDisplayScenario {
  readonly content: string
  readonly fileName: string
  readonly viewMode: 'rendered' | 'raw'
  readonly searchQuery?: string
  readonly structuredSearch?: { readonly query: string; readonly activeIndex: number }
}

export const scenarioOf = (variant: ViewerDisplayVariant): ViewerDisplayScenario => {
  switch (variant) {
    case 'markdown':
      return { content: MARKDOWN, fileName: 'notes.md', viewMode: 'rendered' }
    case 'markdown-raw':
      return { content: MARKDOWN, fileName: 'notes.md', viewMode: 'raw' }
    case 'json':
      return { content: JSON_CONTENT, fileName: 'status.json', viewMode: 'rendered' }
    case 'jsonl':
      return { content: JSONL_CONTENT, fileName: 'events.jsonl', viewMode: 'rendered' }
    case 'text':
      return { content: TEXT, fileName: 'answer.ts', viewMode: 'rendered' }
    case 'searched':
      return { content: TEXT, fileName: 'answer.ts', viewMode: 'raw', searchQuery: 'answer' }
    case 'json-searched':
      return {
        content: JSON_CONTENT,
        fileName: 'status.json',
        viewMode: 'rendered',
        structuredSearch: { query: 'riptide', activeIndex: 0 },
      }
  }
}

export const ViewerDisplayPairDemo = Html.component({
  name: 'ViewerDisplayPairDemo',
  props: Schema.Struct({ variant: ViewerDisplayVariant }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const scenario = scenarioOf(h.props.variant)
    return h.div.class('h-80 w-[32rem] overflow-auto bg-background text-foreground').children(
      ArtifactViewerDisplay(h, {
        content: scenario.content,
        fileName: scenario.fileName,
        viewMode: scenario.viewMode,
        renderedMarkdown: [h.p.class('p-4').children('Rendered markdown')],
        searchQuery: scenario.searchQuery,
        structuredSearch: scenario.structuredSearch,
      }),
    )
  },
})
