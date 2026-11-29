import { Island } from '@humanlayer/ui/effect-ui/Island'

import { CreateProjectPrompt as CreateProjectPromptUi, CreateProjectPromptEvents } from './CreateProjectPrompt.ui'

export function CreateProjectPrompt({ onCreate }: { onCreate: () => void }) {
	return (
		<Island
			component={CreateProjectPromptUi}
			props={{}}
			onEmit={(event) =>
				CreateProjectPromptEvents.match(event, {
					RequestedCreate: () => onCreate(),
				})
			}
		/>
	)
}
