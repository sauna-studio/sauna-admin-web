/** The value of a datetime-local field, read as Japan time. Returns null when it is incomplete. */
export function japanMinute(local: string): string | null {
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
	const time = new Date(local + ':00+09:00');
	return Number.isNaN(time.getTime()) ? null : time.toISOString().slice(0, 19) + 'Z';
}
export const localMinute = (time: number) =>
	new Date(time + 9 * 3_600_000).toISOString().slice(0, 16);
