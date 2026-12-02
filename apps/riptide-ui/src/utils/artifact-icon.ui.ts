import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { isImageFile } from '@humanlayer/ui/lib/file-types'
import { cn } from '@humanlayer/ui/lib/utils'
import { FileEdit, FilePlus, FileText, FileUp, Image } from 'lucide'

import type { ArtifactCategory } from './sidebar-transforms'

export interface ArtifactIconInput {
	fileName: string
	category?: ArtifactCategory
	storageType?: string | null
}

const DEFAULT_SIZE = 'w-4 h-4'

export const getArtifactIconNode = <Msg>(
	h: Html.H<Msg>,
	input: ArtifactIconInput,
	sizeClasses: string = DEFAULT_SIZE,
) => {
	const base = cn(sizeClasses, 'flex-shrink-0')

	if (isImageFile(input.fileName)) {
		return Icon(h, 'Image', Image, { class: cn(base, 'text-[var(--terminal-accent-alt)]') })
	}

	if (input.category === 'unreferenced') {
		if (input.storageType === 's3') {
			return Icon(h, 'FileUp', FileUp, { class: cn(base, 'text-[var(--terminal-accent-alt)]') })
		}
		return Icon(h, 'FileText', FileText, { class: cn(base, 'text-[var(--terminal-fg-dim)]') })
	}

	switch (input.category) {
		case 'edited':
			return Icon(h, 'FileEdit', FileEdit, { class: cn(base, 'text-[var(--terminal-warning)]') })
		case 'new':
			return Icon(h, 'FilePlus', FilePlus, { class: cn(base, 'text-[var(--terminal-success)]') })
		default:
			return Icon(h, 'FileText', FileText, { class: cn(base, 'text-[var(--terminal-accent)]') })
	}
}
