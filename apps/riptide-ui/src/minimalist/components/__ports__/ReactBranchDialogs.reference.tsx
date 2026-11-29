// HandoffDialog as it was before the port, kept for the pair stories. Its action and handlers are idle here.
import { useState } from 'react'

import { Dialog } from '@/minimalist/components/Dialog'
import { AGENT_NAMES, type ModelOption } from '@/minimalist/lib/models'

export function ReactHandoffDialog({ model, onClose }: { model: ModelOption; onClose: () => void }) {
	const [includeToolCalls, setIncludeToolCalls] = useState(true)
	const agent = AGENT_NAMES[model.agent]
	return (
		<Dialog
			title={`Hand off to ${agent}`}
			description={`${agent} continues on ${model.label} in a new session with the conversation so far and the same files. This session stays as it is.`}
			busy={false}
			error={null}
			onClose={onClose}
			onSubmit={() => {}}
		>
			<label className="check-row">
				<input
					type="checkbox"
					checked={includeToolCalls}
					disabled={false}
					onChange={(event) => setIncludeToolCalls(event.target.checked)}
				/>
				Include tool calls and results
			</label>
			<div className="dialog-actions">
				<button type="button" className="btn" onClick={onClose} disabled={false}>
					Cancel
				</button>
				<button type="submit" className="btn primary" disabled={false} autoFocus>
					Hand off
				</button>
			</div>
		</Dialog>
	)
}
