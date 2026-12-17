import { ORPCError } from '@orpc/client'
import { describe, expect, test } from 'vitest'

import { isAuthFailure } from '@/orpc/retry-policy'

const apiError = (code: string, status: number) => new ORPCError(code, { defined: true, status })

describe('an error that ends the daemon', () => {
	test.each([
		['an invalid login', apiError('UNAUTHORIZED', 401), ['artifacts', 'upsert']],
		['an invalid login with status 403', apiError('UNAUTHORIZED', 403), ['artifacts', 'createUpload']],
		['a 401 anywhere else', apiError('UNAUTHORIZED', 401), ['sessions', 'update']],
		['a refused host', apiError('FORBIDDEN', 403), ['hosts', 'heartbeat']],
	])('is %s', (_name, error, path) => {
		expect(isAuthFailure(error, path)).toBe(true)
	})
})

describe('an error that the daemon survives', () => {
	test.each([
		['a refused artifact', apiError('FORBIDDEN', 403), ['artifacts', 'upsert']],
		['a refused upload', apiError('FORBIDDEN', 403), ['artifacts', 'createUpload']],
		['a refused download', apiError('FORBIDDEN', 403), ['artifacts', 'downloadUrl']],
		['a refused session event', apiError('FORBIDDEN', 403), ['sessions', 'events', 'create']],
		['a refused repository report', apiError('FORBIDDEN', 403), ['sessions', 'repositories', 'report']],
		['a refused comment', apiError('FORBIDDEN', 403), ['comments', 'reply']],
		['a billing error', apiError('PAYMENT_REQUIRED', 402), ['artifacts', 'upsert']],
		['a bad request', apiError('BAD_REQUEST', 400), ['sessions', 'update']],
		['a server error', apiError('INTERNAL_SERVER_ERROR', 500), ['sessions', 'update']],
		['a network error', new Error('Network error'), ['sessions', 'update']],
		['nothing', undefined, ['sessions', 'update']],
	])('is %s', (_name, error, path) => {
		expect(isAuthFailure(error, path)).toBe(false)
	})
})
