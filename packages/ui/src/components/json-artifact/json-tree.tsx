import { Island } from '../../effect-ui/Island'
import type { JsonArtifactSearchMatch } from './json-artifact-search'
import type { JsonTreeModelResult } from './json-tree-model'
import { JsonTree as JsonTreeUi } from './json-tree.ui'

type JsonTreeModel = Extract<JsonTreeModelResult, { kind: 'model' }>

export interface JsonTreeProps {
	model: JsonTreeModel
	matches?: JsonArtifactSearchMatch[]
	activeMatchIndex?: number
}

export function JsonTree({ model, matches, activeMatchIndex }: JsonTreeProps) {
	return <Island component={JsonTreeUi} props={{ model, matches, activeMatchIndex }} />
}
