interface Running {
	status: string;
	totalBytes: number;
	downloadedBytes: number;
}

/** How far along everything being downloaded is, as a whole percent. Null when nothing is. */
export function overallProgress(downloads: Record<string, Running>): number | null {
	const running = Object.values(downloads).filter((d) => d.status === "downloading" || d.status === "verifying");
	if (running.length === 0) return null;
	const total = running.reduce((sum, d) => sum + d.totalBytes, 0);
	const done = running.reduce((sum, d) => sum + d.downloadedBytes, 0);
	return total > 0 ? Math.floor((done / total) * 100) : 0;
}
