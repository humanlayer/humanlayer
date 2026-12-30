// Every sync manager has these, also the ones in tests, so this module imports nothing.

/** Which failures an agent has heard about, so a file that keeps failing is mentioned once. */
export interface UploadFailureNotices {
	/** True unless the last failure of the file was the same, for example the same version and reason. */
	isNew(fileName: string, version: string): boolean
	/** Whether any version of the file has failed. */
	has(fileName: string): boolean
	/** The file reached the cloud, so its next failure is news. */
	forget(fileName: string): void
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
		forget: (fileName) => void versions.delete(fileName),
	}
}
