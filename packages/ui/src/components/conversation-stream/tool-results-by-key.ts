import type { ConversationEvent } from './types'

// Helper to create toolResultsByKey
export function createToolResultsByKey(events: ConversationEvent[]): Record<string, ConversationEvent> {
  const results: Record<string, ConversationEvent> = {}
  for (const event of events) {
    if (event.eventType === 'tool_result' && event.toolResultForId) {
      results[event.toolResultForId] = event
    }
  }
  return results
}
