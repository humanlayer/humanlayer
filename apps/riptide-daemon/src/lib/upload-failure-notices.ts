// Every sync manager has these, also the ones in tests, so this module imports nothing.

/** Which failed versions an agent has heard about, so a file that keeps failing is mentioned once. */
export interface UploadFailureNotices {
	/** True the first time a version of a file fails, and when it is refused after that. */
	isNew(fileName: string, version: string): boolean
	/** Whether any version of the file has failed. */
	has(fileName: string): boolean
}

export function createUploadFailureNotices(): UploadFailureNotices {
	const versions = new Map<string, string>()
	return {
		isNew: (fileName, version) => {
			if (versions.get(fileName) === version) return false
			versions.set(fileName, version)
			return true
		},
		has: (fileName) => versions.has(fileName),
	}
}
