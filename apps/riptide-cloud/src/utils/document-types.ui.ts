import type { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'

import { type DocumentType, getDocumentTypeColor, getDocumentTypeLabel } from '@/utils/document-types'

// `DocumentTypeBadge(h, { type })`: the outline badge tinted with the document type's colour; chain handlers on the result.
export const DocumentTypeBadge = <Msg>(h: Html.H<Msg>, input: { readonly type: DocumentType }) => {
	const color = getDocumentTypeColor(input.type)
	return Badge(h, { variant: 'outline', class: 'text-[10px] py-0 px-1.5 font-mono' })
		.style({
			borderColor: `color-mix(in srgb, ${color} 50%, transparent)`,
			backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)`,
			color,
		})
		.children(getDocumentTypeLabel(input.type))
}
