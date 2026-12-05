/**
 * Run async jobs one at a time, in the order they were asked for. For
 * read-modify-write updates (read the stored list, change it, write it back):
 * two that overlap would each start from the same copy, and the second
 * write would drop the first one's change.
 *
 * A failed job rejects its own caller and does not stop the jobs after it.
 */
export function createSerialQueue() {
	let tail: Promise<unknown> = Promise.resolve();
	return function enqueue<T>(job: () => Promise<T>): Promise<T> {
		const result = tail.then(job, job);
		tail = result.catch(() => {});
		return result;
	};
}
