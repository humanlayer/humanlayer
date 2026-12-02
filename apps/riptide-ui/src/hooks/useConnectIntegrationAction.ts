export type ConnectableIntegration = 'linear' | 'jira' | 'github'

export type ConnectIntegrationOutcome = 'already-connected' | 'started' | 'failed'

export const INTEGRATION_NAMES: Record<ConnectableIntegration, string> = {
	linear: 'Linear',
	jira: 'Jira',
	github: 'GitHub',
}
