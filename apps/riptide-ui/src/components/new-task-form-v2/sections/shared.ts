/**
 * shared.ts
 *
 * Shared types and constants used across NewTaskFormV2 section components.
 */

// --- Axis types ---

export type IssueSource = 'inline' | 'linear' | 'jira' | 'github'
export type Workflow = 'rpi' | 'outline_only' | 'prd_tdd' | 'oneshot' | 'freeform'
export type WorkspaceTiming = 'now' | 'later' | 'never'

export function normalizeSelectableWorkflow(workflow: Workflow): Workflow {
	return workflow === 'rpi' ? 'outline_only' : workflow
}

// --- Workflow options constant ---

export const WORKFLOW_OPTIONS: { value: Workflow; label: string; description: string; badge?: string }[] = [
	{
		value: 'outline_only',
		label: 'RPI',
		description: 'Structured workflow with Research / Plan / Implement phases',
	},
	{
		value: 'prd_tdd',
		label: 'PRD-Oriented',
		description: 'Workflow with Product Requirements and Deep Technical Design phases',
		badge: 'alpha',
	},
	{
		value: 'oneshot',
		label: 'Oneshot',
		description: 'Implement the ticket or task directly',
	},
	{
		value: 'freeform',
		label: 'Freeform',
		description: 'A named group of ad-hoc agent sessions',
	},
]
