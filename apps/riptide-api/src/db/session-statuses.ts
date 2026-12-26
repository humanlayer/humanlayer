import { DAEMON_ACTIVE_SESSION_STATUSES, type SessionStatus } from '@humanlayer/db/tables/sessions'

/**
 * Session statuses that indicate the session is actively running or waiting,
 * i.e. the daemon process may still be alive.
 */
export const ACTIVE_SESSION_STATUSES: SessionStatus[] = [...DAEMON_ACTIVE_SESSION_STATUSES]

// Queueing must wait for the interrupt acknowledgment, even if another send arrives first.
// Keep shutdown's active and interrupted status sets separate.
const ACTIVE_SESSION_STATUS_SET = new Set<string>([...ACTIVE_SESSION_STATUSES, 'interrupt_requested'])

export const isSessionActive = (status: SessionStatus): boolean => ACTIVE_SESSION_STATUS_SET.has(status)
