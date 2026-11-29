import { Island } from '@humanlayer/ui/effect-ui/Island'
import * as Option from 'effect/Option'
import * as Schema from 'effect/Schema'

import { ErrorDetails as ErrorDetailsUi } from './ErrorDetails.ui'

interface ErrorDetailsProps {
	error: unknown
	componentStack?: string | null
}

/**
 * Formats error information into a structured string for copying.
 */
const ErrorDisplay = Schema.instanceOf(Error)

export const parseErrorDisplay = (error: unknown) => {
	const nativeError = Option.getOrUndefined(Schema.decodeUnknownOption(ErrorDisplay)(error))
	if (nativeError) return { name: nativeError.name, message: nativeError.message, stack: nativeError.stack }

	const message = Option.getOrUndefined(Schema.decodeUnknownOption(Schema.String)(error))
	return message
		? { name: 'Error', message, stack: undefined }
		: { name: 'Error', message: 'Unknown error', stack: undefined }
}

export function formatErrorForCopy(
	error: ReturnType<typeof parseErrorDisplay>,
	componentStack?: string | null,
): string {
	const lines: string[] = []

	lines.push(`Error: ${error.name}`)
	lines.push(`Message: ${error.message}`)
	if (error.stack) {
		lines.push('')
		lines.push('Stack Trace:')
		lines.push(error.stack)
	}

	if (componentStack) {
		lines.push('')
		lines.push('Component Stack:')
		lines.push(componentStack)
	}

	return lines.join('\n')
}

/**
 * Expandable error details component with copy functionality.
 * Shows error name, message, stack trace, and component stack in separate sections.
 */
export function ErrorDetails({ error, componentStack }: ErrorDetailsProps) {
	return <Island component={ErrorDetailsUi} props={{ error, componentStack }} />
}
